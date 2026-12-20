<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class ProductImportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_csv_import_creates_products_and_reports_bad_rows(): void
    {
        [$admin, $headers, $department] = $this->boot();
        $csv = "name,sku,barcode,category,brand,unit,department,cost_price,selling_price,tax_rate\n"
            ."Test Notebook,NB-1,1111,Stationery,Acme,pcs,{$department->name},120,250,0\n"
            ."Test Pen,,2222,Stationery,Acme,pcs,{$department->id},30,80,0\n"
            .",BAD-1,,,,,{$department->name},10,20,0\n";

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/products/import', [
                'file' => UploadedFile::fake()->createWithContent('products.csv', $csv),
            ])->assertOk();

        $result = $response->json('data');
        $this->assertSame(2, $result['imported']);
        $this->assertSame(1, $result['failed']);
        $this->assertCount(1, $result['errors']);
        $this->assertSame(2, Product::query()->where('name', 'like', 'Test %')->count());

        $notebook = Product::query()->where('name', 'Test Notebook')->firstOrFail();
        $this->assertEquals(120, (float) $notebook->cost_price);
        $this->assertEquals(250, (float) $notebook->selling_price);
        $this->assertSame('NB-1', $notebook->sku);
        $this->assertSame('Stationery', $notebook->category->name);
        $this->assertSame('Acme', $notebook->brand->name);
        $this->assertSame('pcs', $notebook->unit->name);
        $this->assertSame('1111', $notebook->barcodes->first()->barcode);
    }

    public function test_excel_import_creates_products(): void
    {
        [$admin, $headers, $department] = $this->boot();

        $file = $this->xlsxFile([
            ['name', 'sku', 'department', 'selling_price'],
            ['Excel Marker', 'MK-1', $department->name, '450'],
        ]);

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/products/import', ['file' => $file])
            ->assertOk();

        $this->assertSame(1, $response->json('data.imported'));
        $product = Product::query()->where('name', 'Excel Marker')->firstOrFail();
        $this->assertEquals(450, (float) $product->selling_price);
    }

    public function test_default_department_is_used_when_column_is_missing(): void
    {
        [$admin, $headers, $department] = $this->boot();
        $csv = "name,sku,selling_price\nLoose Item,L-1,99\n";

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/products/import', [
                'file' => UploadedFile::fake()->createWithContent('products.csv', $csv),
                'default_department_id' => $department->id,
            ])->assertOk();

        $this->assertSame(1, $response->json('data.imported'));
        $this->assertSame(
            (int) $department->id,
            (int) Product::query()->where('name', 'Loose Item')->firstOrFail()->department_id,
        );
    }

    public function test_staff_without_permission_cannot_import(): void
    {
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];

        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/products/import', [
                'file' => UploadedFile::fake()->createWithContent('products.csv', "name\nx\n"),
            ])->assertStatus(403);
    }

    /** @return array{0: User, 1: array<string, string>, 2: Department} */
    private function boot(): array
    {
        return [
            User::query()->where('email', 'owner@demo.local')->firstOrFail(),
            [
                'Accept' => 'application/json',
                'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
            ],
            Department::query()->firstOrFail(),
        ];
    }

    /** @param array<int, array<int, string>> $rows */
    private function xlsxFile(array $rows): UploadedFile
    {
        $shared = [];
        $sheetRows = '';
        foreach ($rows as $rowIndex => $row) {
            $cells = '';
            foreach ($row as $columnIndex => $value) {
                $column = '';
                $index = $columnIndex + 1;
                while ($index > 0) {
                    $remainder = ($index - 1) % 26;
                    $column = chr(65 + $remainder).$column;
                    $index = intdiv($index - 1, 26);
                }
                $shared[] = $value;
                $cells .= '<c r="'.$column.($rowIndex + 1).'" t="s"><v>'.(count($shared) - 1).'</v></c>';
            }
            $sheetRows .= '<row r="'.($rowIndex + 1).'">'.$cells.'</row>';
        }

        $strings = implode('', array_map(
            fn (string $value) => '<si><t>'.htmlspecialchars($value, ENT_XML1).'</t></si>',
            $shared,
        ));
        $sharedXml = '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'.$strings.'</sst>';
        $sheetXml = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'.$sheetRows.'</sheetData></worksheet>';

        $path = tempnam(sys_get_temp_dir(), 'import').'.xlsx';
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::CREATE);
        $zip->addFromString('xl/sharedStrings.xml', $sharedXml);
        $zip->addFromString('xl/worksheets/sheet1.xml', $sheetXml);
        $zip->close();

        return new UploadedFile(
            $path,
            'products.xlsx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            null,
            true,
        );
    }
}
