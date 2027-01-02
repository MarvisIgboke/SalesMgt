<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Department;
use App\Models\Product;
use App\Models\ProductBarcode;
use App\Models\Unit;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ProductImportService
{
    private const ALIASES = [
        'product name' => 'name', 'item name' => 'name', 'name' => 'name',
        'sku' => 'sku', 'code' => 'sku',
        'barcode' => 'barcode', 'barcodes' => 'barcode',
        'category' => 'category', 'brand' => 'brand', 'unit' => 'unit',
        'department' => 'department', 'department name' => 'department', 'department id' => 'department',
        'cost price' => 'cost_price', 'cost' => 'cost_price',
        'type' => 'type', 'item type' => 'type',
        'selling price' => 'selling_price', 'sell price' => 'selling_price', 'price' => 'selling_price',
        'tax rate' => 'tax_rate', 'tax' => 'tax_rate',
        'low stock threshold' => 'low_stock_threshold', 'reorder level' => 'low_stock_threshold',
        'requires expiry' => 'requires_expiry', 'expiry date' => 'expiry_date',
        'freshness days' => 'freshness_days', 'is active' => 'is_active', 'active' => 'is_active',
    ];

    /** @return array<int, array<string, string>> */
    public function parse(UploadedFile $file): array
    {
        $extension = strtolower($file->getClientOriginalExtension());
        $rows = in_array($extension, ['xlsx', 'xlsm'], true)
            ? $this->readXlsx($file)
            : $this->readCsv($file);

        if (count($rows) === 0) {
            throw new ApiException('EMPTY_IMPORT_FILE', 'The file contains no rows.', 422);
        }

        $headers = array_shift($rows);
        $keys = array_map(fn ($header) => $this->normalizeHeader((string) $header), $headers);
        $records = [];
        $line = 1;

        foreach ($rows as $row) {
            $line += 1;
            $values = array_values($row);
            $record = [];
            foreach ($keys as $index => $key) {
                if ($key === '') {
                    continue;
                }
                $record[$key] = trim((string) ($values[$index] ?? ''));
            }
            if (array_filter($record) === []) {
                continue;
            }
            $record['__line'] = $line;
            $records[] = $record;
        }

        if (! in_array('name', $keys, true)) {
            throw new ApiException('IMPORT_HEADER_MISSING', 'The file must have a "name" column.', 422);
        }

        return $records;
    }

    /** @param array<int, array<string, string>> $records */
    public function import(User $user, array $records, ?int $defaultDepartmentId = null): array
    {
        $imported = 0;
        $failed = 0;
        $errors = [];

        DB::transaction(function () use ($user, $records, $defaultDepartmentId, &$imported, &$failed, &$errors) {
            foreach ($records as $record) {
                $line = (int) ($record['__line'] ?? 0);
                try {
                    $name = (string) ($record['name'] ?? '');
                    if ($name === '') {
                        throw new ApiException('NAME_REQUIRED', 'Product name is required.');
                    }
                    if (mb_strlen($name) > 200) {
                        throw new ApiException('NAME_TOO_LONG', 'Product name exceeds 200 characters.');
                    }

                    $departmentId = $this->resolveDepartment($record['department'] ?? null, $defaultDepartmentId);
                    $barcode = (string) ($record['barcode'] ?? '');

                    $isService = strtolower(trim((string) ($record['type'] ?? 'product'))) === 'service';
                    $product = Product::create([
                        'business_id' => TenantContext::businessId(),
                        'name' => $name,
                        'type' => $isService ? 'service' : 'product',
                        'sku' => $this->nullable($record['sku'] ?? null, 100),
                        'category_id' => $this->resolveName(Category::class, $record['category'] ?? null),
                        'brand_id' => $this->resolveName(Brand::class, $record['brand'] ?? null),
                        'unit_id' => $this->resolveUnit($record['unit'] ?? null),
                        'department_id' => $departmentId,
                        'cost_price' => $this->amount($record['cost_price'] ?? null),
                        'selling_price' => $this->amount($record['selling_price'] ?? null),
                        'tax_rate' => $this->amount($record['tax_rate'] ?? null),
                        'low_stock_threshold' => $isService
                            ? null
                            : (isset($record['low_stock_threshold']) && $record['low_stock_threshold'] !== ''
                                ? $this->amount($record['low_stock_threshold'])
                                : null),
                        'requires_expiry' => $isService ? false : $this->boolean($record['requires_expiry'] ?? null),
                        'expiry_date' => $isService ? null : $this->date($record['expiry_date'] ?? null),
                        'freshness_days' => $isService ? null : $this->positiveInt($record['freshness_days'] ?? null),
                        'is_active' => $this->boolean($record['is_active'] ?? null, true),
                    ]);

                    if ($barcode !== '') {
                        ProductBarcode::firstOrCreate([
                            'business_id' => TenantContext::businessId(),
                            'barcode' => $barcode,
                        ], ['product_id' => $product->id]);
                    }

                    $imported += 1;
                } catch (\Throwable $exception) {
                    $failed += 1;
                    $errors[] = sprintf('Row %d: %s', $line, $exception->getMessage());
                }
            }
        });

        AuditLog::record('product.imported', 'product', null, [
            'imported' => $imported,
            'failed' => $failed,
            'file' => $user->name,
        ]);

        return ['imported' => $imported, 'failed' => $failed, 'errors' => array_slice($errors, 0, 20)];
    }

    /** @return array<int, array<int, string>> */
    private function readCsv(UploadedFile $file): array
    {
        $handle = fopen($file->getRealPath(), 'r');
        if ($handle === false) {
            throw new ApiException('CSV_READ_FAILED', 'Could not read the CSV file.', 422);
        }

        $delimiter = str_contains((string) fgets($handle), ';') ? ';' : ',';
        rewind($handle);

        $rows = [];
        while (($row = fgetcsv($handle, 4096, $delimiter)) !== false) {
            $rows[] = array_map(fn ($cell) => is_string($cell) ? trim($cell) : '', $row);
        }
        fclose($handle);

        return $rows;
    }

    /** @return array<int, array<int, string>> */
    public function parseXlsxPublic(UploadedFile $file): array
    {
        return $this->readXlsx($file);
    }

    /** @return array<int, array<int, string>> */
    private function readXlsx(UploadedFile $file): array
    {
        $zip = new \ZipArchive();
        if ($zip->open($file->getRealPath()) !== true) {
            throw new ApiException('XLSX_READ_FAILED', 'Could not read the Excel workbook.', 422);
        }

        $shared = [];
        $sharedXml = $zip->getFromName('xl/sharedStrings.xml');
        if ($sharedXml !== false) {
            $doc = simplexml_load_string($sharedXml);
            if ($doc !== false) {
                foreach ($doc->si as $item) {
                    $text = '';
                    foreach ($item->t as $node) {
                        $text .= (string) $node;
                    }
                    foreach ($item->r as $run) {
                        $text .= (string) $run->t;
                    }
                    $shared[] = $text;
                }
            }
        }

        $sheetXml = $zip->getFromName('xl/worksheets/sheet1.xml');
        $zip->close();
        if ($sheetXml === false) {
            throw new ApiException('XLSX_SHEET_MISSING', 'The workbook has no readable first sheet.', 422);
        }

        $doc = simplexml_load_string($sheetXml);
        if ($doc === false) {
            throw new ApiException('XLSX_READ_FAILED', 'Could not parse the Excel worksheet.', 422);
        }
        $doc->registerXPathNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');

        $rows = [];
        foreach ($doc->xpath('//m:sheetData/m:row') ?: [] as $row) {
            $cells = [];
            foreach ($row->c as $cell) {
                $reference = (string) $cell['r'];
                $letters = strtoupper(preg_replace('/[^A-Z]/', '', $reference) ?? '');
                $column = 0;
                foreach (str_split($letters) as $letter) {
                    $column = $column * 26 + (ord($letter) - 64);
                }
                $column -= 1;

                $type = (string) $cell['t'];
                $raw = (string) ($cell->v ?? '');
                if ($type === 's') {
                    $value = $shared[(int) $raw] ?? '';
                } elseif ($type === 'inlineStr') {
                    $value = (string) ($cell->is->t ?? '');
                } else {
                    $value = $raw;
                }
                $cells[$column] = $value;
            }
            if ($cells !== []) {
                ksort($cells);
                $rows[] = array_values($cells);
            }
        }

        return $rows;
    }

    private function normalizeHeader(string $header): string
    {
        $key = strtolower(trim($header));
        $key = str_replace(['_', '-', '  '], ' ', $key);
        $key = preg_replace('/\s+/', ' ', $key) ?? $key;

        return self::ALIASES[$key] ?? str_replace(' ', '_', $key);
    }

    private function resolveDepartment(mixed $value, ?int $default): int
    {
        $value = trim((string) $value);
        if ($value === '' && $default !== null) {
            return $default;
        }
        if ($value === '') {
            throw new ApiException('DEPARTMENT_REQUIRED', 'A department is required.');
        }

        if (ctype_digit($value)) {
            $department = Department::query()->find((int) $value);
            if ($department !== null) {
                return (int) $department->id;
            }
        }

        $department = Department::query()
            ->where('business_id', TenantContext::businessId())
            ->whereRaw('LOWER(name) = ?', [Str::lower($value)])
            ->first();
        if ($department === null) {
            throw new ApiException('DEPARTMENT_NOT_FOUND', sprintf('Department "%s" was not found.', $value));
        }

        return (int) $department->id;
    }

    /** @param class-string $model */
    private function resolveName(string $model, mixed $value): ?int
    {
        $value = trim((string) $value);
        if ($value === '') {
            return null;
        }

        return $model::query()->firstOrCreate([
            'business_id' => TenantContext::businessId(),
            'name' => $value,
        ])->id;
    }

    private function resolveUnit(mixed $value): ?int
    {
        $value = trim((string) $value);
        if ($value === '') {
            return null;
        }

        return Unit::query()->firstOrCreate(
            ['business_id' => TenantContext::businessId(), 'name' => $value],
            ['code' => Str::lower(Str::substr($value, 0, 3))],
        )->id;
    }

    private function nullable(mixed $value, int $max): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : mb_strcut($value, 0, $max);
    }

    private function amount(mixed $value): float
    {
        $value = trim((string) $value);
        if ($value === '') {
            return 0.0;
        }
        $clean = str_replace([',', '₦', 'NGN', ' '], '', $value);
        if (! is_numeric($clean)) {
            throw new ApiException('INVALID_NUMBER', sprintf('"%s" is not a valid number.', $value));
        }

        return round((float) $clean, 3);
    }

    private function boolean(mixed $value, bool $default = false): bool
    {
        $value = strtolower(trim((string) $value));
        if ($value === '') {
            return $default;
        }

        return in_array($value, ['1', 'yes', 'y', 'true', 'active'], true);
    }

    private function date(mixed $value): ?string
    {
        $value = trim((string) $value);
        if ($value === '') {
            return null;
        }
        try {
            return Carbon::parse($value)->toDateString();
        } catch (\Throwable) {
            throw new ApiException('INVALID_DATE', sprintf('"%s" is not a valid date.', $value));
        }
    }

    private function positiveInt(mixed $value): ?int
    {
        $value = trim((string) $value);
        if ($value === '') {
            return null;
        }
        if (! ctype_digit($value) || (int) $value < 1) {
            throw new ApiException('INVALID_INTEGER', sprintf('"%s" is not a valid positive integer.', $value));
        }

        return (int) $value;
    }
}
