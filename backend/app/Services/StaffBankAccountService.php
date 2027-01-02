<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Business;
use App\Models\Department;
use App\Models\HrPayrollLine;
use App\Models\HrPayrollRun;
use App\Models\StaffBankAccount;
use App\Models\StaffBankInstruction;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class StaffBankAccountService
{
    public const STATUS_PENDING = 'pending_verification';

    public const STATUS_ACTIVE = 'active';

    public const STATUS_INACTIVE = 'inactive';

    public const STATUS_REJECTED = 'rejected';

    public function canSeeFullNumbers(User $actor): bool
    {
        return $actor->can('finance.payment_approve')
            || $actor->can('finance.view')
            || $actor->can('staff.edit')
            || $actor->hasRole('Super Admin')
            || $actor->hasRole('Business Admin');
    }

    public function canVerify(User $actor): bool
    {
        return $actor->can('finance.payment_approve')
            || $actor->hasRole('Super Admin')
            || $actor->hasRole('Business Admin');
    }

    public function canManage(User $actor): bool
    {
        return $actor->can('hr.manage')
            || $actor->can('staff.edit')
            || $actor->can('finance.view')
            || $actor->hasRole('Super Admin')
            || $actor->hasRole('Business Admin');
    }

    public function list(User $actor, array $filters = []): array
    {
        $full = $this->canSeeFullNumbers($actor);
        $query = StaffBankAccount::query()
            ->with(['user', 'verifier', 'creator'])
            ->when(! empty($filters['user_id']), fn ($q) => $q->where('user_id', (int) $filters['user_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->orderByDesc('is_primary')
            ->orderByDesc('id')
            ->get();

        return $query->map(fn (StaffBankAccount $a) => $a->present($full))->values()->all();
    }

    public function register(User $actor, User $employee, array $data): StaffBankAccount
    {
        if (! $this->canManage($actor) && (int) $actor->id !== (int) $employee->id) {
            throw new ApiException('FORBIDDEN', 'You cannot attach a bank account for this staff member.', 403);
        }

        return DB::transaction(function () use ($actor, $employee, $data) {
            if (! empty($data['is_primary'])) {
                StaffBankAccount::query()->where('user_id', $employee->id)->update(['is_primary' => false]);
            }

            $account = StaffBankAccount::create([
                'business_id' => TenantContext::businessId(),
                'user_id' => (int) $employee->id,
                'account_name' => trim((string) $data['account_name']),
                'account_number' => trim((string) $data['account_number']),
                'bank_name' => trim((string) $data['bank_name']),
                'bank_code' => $data['bank_code'] ?? null,
                'branch_name' => $data['branch_name'] ?? null,
                'swift_code' => $data['swift_code'] ?? null,
                'is_primary' => ! empty($data['is_primary']),
                'status' => self::STATUS_PENDING,
                'created_by' => $actor->id,
            ]);

            AuditLog::record('staff_bank_account.created', 'staff_bank_account', (int) $account->id, [
                'user_id' => (int) $employee->id,
                'bank_name' => $account->bank_name,
                'status' => self::STATUS_PENDING,
            ]);

            return $account->load(['user', 'verifier', 'creator']);
        });
    }

    public function update(User $actor, StaffBankAccount $account, array $data): StaffBankAccount
    {
        if (! $this->canManage($actor) && (int) $actor->id !== (int) $account->user_id) {
            throw new ApiException('FORBIDDEN', 'You cannot edit this bank account.', 403);
        }
        if ($account->status === self::STATUS_ACTIVE) {
            throw new ApiException('ACCOUNT_ACTIVE', 'Deactivate the verified account before editing it, or attach a replacement account.', 422);
        }

        return DB::transaction(function () use ($actor, $account, $data) {
            if (! empty($data['is_primary'])) {
                StaffBankAccount::query()->where('user_id', $account->user_id)->update(['is_primary' => false]);
            }

            $account->forceFill([
                'account_name' => trim((string) ($data['account_name'] ?? $account->account_name)),
                'account_number' => trim((string) ($data['account_number'] ?? $account->account_number)),
                'bank_name' => trim((string) ($data['bank_name'] ?? $account->bank_name)),
                'bank_code' => array_key_exists('bank_code', $data) ? ($data['bank_code'] ?: null) : $account->bank_code,
                'branch_name' => array_key_exists('branch_name', $data) ? ($data['branch_name'] ?: null) : $account->branch_name,
                'swift_code' => array_key_exists('swift_code', $data) ? ($data['swift_code'] ?: null) : $account->swift_code,
                'is_primary' => array_key_exists('is_primary', $data) ? ! empty($data['is_primary']) : $account->is_primary,
                'status' => self::STATUS_PENDING,
                'verified_by' => null,
                'verified_at' => null,
                'verification_note' => null,
            ])->save();

            AuditLog::record('staff_bank_account.updated', 'staff_bank_account', (int) $account->id, [
                'user_id' => (int) $account->user_id,
                'status' => self::STATUS_PENDING,
            ]);

            return $account->fresh(['user', 'verifier', 'creator']);
        });
    }

    public function verify(User $actor, StaffBankAccount $account, ?string $note = null): StaffBankAccount
    {
        abort_unless($this->canVerify($actor), 403);
        if ($account->status !== self::STATUS_PENDING) {
            throw new ApiException('ACCOUNT_NOT_PENDING', 'Only an account awaiting verification can be verified.', 422);
        }

        return DB::transaction(function () use ($actor, $account, $note) {
            if ($account->is_primary) {
                StaffBankAccount::query()
                    ->where('user_id', $account->user_id)
                    ->where('id', '!=', $account->id)
                    ->where('status', self::STATUS_ACTIVE)
                    ->update(['status' => self::STATUS_INACTIVE]);
            }

            $account->forceFill([
                'status' => self::STATUS_ACTIVE,
                'verified_by' => $actor->id,
                'verified_at' => now(),
                'verification_note' => $note,
            ])->save();

            AuditLog::record('staff_bank_account.verified', 'staff_bank_account', (int) $account->id, [
                'user_id' => (int) $account->user_id,
                'verified_by' => (int) $actor->id,
            ]);

            return $account->fresh(['user', 'verifier', 'creator']);
        });
    }

    public function reject(User $actor, StaffBankAccount $account, ?string $reason): StaffBankAccount
    {
        abort_unless($this->canVerify($actor), 403);
        if ($account->status !== self::STATUS_PENDING) {
            throw new ApiException('ACCOUNT_NOT_PENDING', 'Only an account awaiting verification can be rejected.', 422);
        }

        $account->forceFill([
            'status' => self::STATUS_REJECTED,
            'verified_by' => $actor->id,
            'verified_at' => now(),
            'verification_note' => $reason,
        ])->save();

        AuditLog::record('staff_bank_account.rejected', 'staff_bank_account', (int) $account->id, [
            'user_id' => (int) $account->user_id,
            'reason' => $reason,
        ]);

        return $account->fresh(['user', 'verifier', 'creator']);
    }

    public function deactivate(User $actor, StaffBankAccount $account): StaffBankAccount
    {
        abort_unless($this->canManage($actor) || $this->canVerify($actor), 403);
        $account->forceFill(['status' => self::STATUS_INACTIVE, 'is_primary' => false])->save();

        AuditLog::record('staff_bank_account.deactivated', 'staff_bank_account', (int) $account->id, [
            'user_id' => (int) $account->user_id,
        ]);

        return $account->fresh(['user', 'verifier', 'creator']);
    }

    public function activeFor(int $userId): ?StaffBankAccount
    {
        return StaffBankAccount::query()
            ->where('user_id', $userId)
            ->where('status', self::STATUS_ACTIVE)
            ->orderByDesc('is_primary')
            ->orderByDesc('id')
            ->first();
    }

    /** Build the bank payment instruction from an approved monthly payroll run. */
    public function instruction(string $month): array
    {
        if (! preg_match('/^\d{4}-\d{2}$/', $month)) {
            throw new ApiException('INVALID_MONTH', 'Provide a month in YYYY-MM format.', 422);
        }

        $monthStart = Carbon::parse($month.'-01')->startOfMonth();
        $run = HrPayrollRun::query()
            ->where('business_id', TenantContext::businessId())
            ->whereDate('month', $monthStart->toDateString())
            ->where('status', 'approved')
            ->latest('id')
            ->first();

        if ($run === null) {
            throw new ApiException(
                'PAYROLL_NOT_APPROVED',
                'An approved payroll run is required for '.$monthStart->format('F Y').' before generating the bank payment instruction.',
                422,
            );
        }

        $lines = HrPayrollLine::query()
            ->where('hr_payroll_run_id', $run->id)
            ->with(['user.roles', 'user.department'])
            ->orderBy('id')
            ->get();

        $departments = Department::query()->where('business_id', TenantContext::businessId())->pluck('name', 'id');
        $rows = [];
        $exceptions = [];

        foreach ($lines as $line) {
            $employee = $line->user;
            $bank = $employee === null ? null : $this->activeFor((int) $employee->id);
            $department = $employee?->department?->name
                ?? ($employee !== null ? ($departments->get($employee->department_id) ?? 'Unassigned') : 'Unassigned');
            $role = $employee?->roles->first()?->name ?? 'Staff';

            $entry = [
                'user_id' => (int) $line->user_id,
                'staff_name' => $employee?->name ?? 'Staff #'.$line->user_id,
                'department' => $department,
                'role' => $role,
                'salary' => round((float) $line->basic, 2),
                'deduction' => round((float) $line->total_deductions, 2),
                'bonus' => round((float) $line->bonus, 2),
                'payable' => round((float) $line->net, 2),
                'account_name' => $bank?->account_name,
                'account_number' => $bank?->account_number,
                'bank_name' => $bank?->bank_name,
                'bank_account_id' => $bank?->id,
            ];

            if ($bank !== null) {
                $rows[] = $entry;
            } else {
                $pending = $employee === null
                    ? null
                    : StaffBankAccount::query()->where('user_id', $employee->id)->where('status', self::STATUS_PENDING)->exists();
                $exceptions[] = $entry + [
                    'reason' => $pending ? 'Bank account pending finance verification' : 'No bank account attached',
                ];
            }
        }

        $business = Business::query()->find(TenantContext::businessId());

        return [
            'month' => $month,
            'month_label' => $monthStart->format('F Y'),
            'reference' => 'BMI-'.$monthStart->format('ym').'-'.strtoupper(substr(md5($run->reference.$month), 0, 6)),
            'payroll_reference' => $run->reference,
            'generated_at' => now()->toIso8601String(),
            'business' => [
                'name' => $business?->name,
                'address' => $business?->address,
                'email' => $business?->email,
                'phone' => $business?->phone,
            ],
            'rows' => $rows,
            'exceptions' => $exceptions,
            'totals' => [
                'staff_count' => count($rows),
                'exception_count' => count($exceptions),
                'salary' => round(array_sum(array_column($rows, 'salary')), 2),
                'deduction' => round(array_sum(array_column($rows, 'deduction')), 2),
                'bonus' => round(array_sum(array_column($rows, 'bonus')), 2),
                'payable' => round(array_sum(array_column($rows, 'payable')), 2),
            ],
        ];
    }

    /** Persist an immutable snapshot whenever an instruction is exported. */
    public function recordExport(User $actor, array $instruction): StaffBankInstruction
    {
        $existing = StaffBankInstruction::query()
            ->where('business_id', TenantContext::businessId())
            ->where('reference', $instruction['reference'])
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        return StaffBankInstruction::create([
            'business_id' => TenantContext::businessId(),
            'hr_payroll_run_id' => null,
            'reference' => $instruction['reference'],
            'month' => $instruction['month'],
            'generated_by' => $actor->id,
            'row_count' => $instruction['totals']['staff_count'],
            'exception_count' => $instruction['totals']['exception_count'],
            'total_payable' => $instruction['totals']['payable'],
            'payload' => $instruction,
        ]);
    }

    public function exports(): array
    {
        return StaffBankInstruction::query()
            ->with('generator')
            ->where('business_id', TenantContext::businessId())
            ->orderByDesc('id')
            ->limit(24)
            ->get()
            ->map(fn (StaffBankInstruction $e) => $e->present())
            ->values()
            ->all();
    }

    /** Generate a genuine .xlsx workbook (no external dependency). */
    public function buildXlsx(array $instruction): string
    {
        $headers = [
            'Staff name', 'Dept', 'Role', 'Salary', 'Deduction', 'Bonus',
            'Payable', 'Account name', 'Account number', 'Bank',
        ];
        $rows = $instruction['rows'];
        $exceptions = $instruction['exceptions'];
        $totals = $instruction['totals'];

        $sheet1 = [];
        $sheet1[] = [[(string) ($instruction['business']['name'] ?? 'SalesMgt'), 'bold']];
        $sheet1[] = [['MONTHLY BANK PAYMENT INSTRUCTION — '.$instruction['month_label'], 'bold']];
        $sheet1[] = [['Reference: '.$instruction['reference'].'  |  Payroll: '.$instruction['payroll_reference']]];
        $sheet1[] = [['Payable to bank: '.($instruction['business']['name'] ?? 'SalesMgt')]];
        $sheet1[] = [];
        $sheet1[] = array_map(fn ($h) => [$h, 'header'], $headers);

        foreach ($rows as $row) {
            $sheet1[] = [
                [(string) $row['staff_name']],
                [(string) $row['department']],
                [(string) $row['role']],
                [$row['salary'], 'money'],
                [$row['deduction'], 'money'],
                [$row['bonus'], 'money'],
                [$row['payable'], 'money'],
                [(string) ($row['account_name'] ?? '')],
                [(string) ($row['account_number'] ?? '')],
                [(string) ($row['bank_name'] ?? '')],
            ];
        }

        $sheet1[] = [
            ['TOTAL', 'bold'],
            ['', 'bold'],
            ['', 'bold'],
            [$totals['salary'], 'total_money'],
            [$totals['deduction'], 'total_money'],
            [$totals['bonus'], 'total_money'],
            [$totals['payable'], 'total_money'],
            ['', 'bold'],
            ['', 'bold'],
            ['', 'bold'],
        ];
        $sheet1[] = [];
        $sheet1[] = [['Prepared by: ______________________   Checked by: ______________________   Approved by: ______________________']];
        $sheet1[] = [['Generated by SalesMgt on '.\Illuminate\Support\Carbon::parse($instruction['generated_at'])->format('d M Y H:i')]];

        $sheet2 = [];
        $sheet2[] = [['EXCEPTIONS — MISSING OR UNVERIFIED BANK ACCOUNTS', 'bold']];
        $sheet2[] = [['Month: '.$instruction['month_label'].'  |  Reference: '.$instruction['reference']]];
        $sheet2[] = [];
        $sheet2[] = array_map(fn ($h) => [$h, 'header'], ['Staff name', 'Dept', 'Role', 'Salary', 'Deduction', 'Bonus', 'Payable', 'Reason']);
        foreach ($exceptions as $row) {
            $sheet2[] = [
                [(string) $row['staff_name']],
                [(string) $row['department']],
                [(string) $row['role']],
                [$row['salary'], 'money'],
                [$row['deduction'], 'money'],
                [$row['bonus'], 'money'],
                [$row['payable'], 'money'],
                [(string) $row['reason']],
            ];
        }
        if ($exceptions === []) {
            $sheet2[] = [['No exceptions — all payable staff have verified bank accounts.']];
        }

        $styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            .'<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>'
            .'<fonts count="3">'
            .'<font><sz val="11"/><name val="Calibri"/></font>'
            .'<font><b/><sz val="11"/><name val="Calibri"/></font>'
            .'<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
            .'</fonts>'
            .'<fills count="3">'
            .'<fill><patternFill patternType="none"/></fill>'
            .'<fill><patternFill patternType="gray125"/></fill>'
            .'<fill><patternFill patternType="solid"><fgColor rgb="FF5B21B6"/><bgColor indexed="64"/></patternFill></fill>'
            .'</fills>'
            .'<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            .'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            .'<cellXfs count="5">'
            .'<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            .'<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
            .'<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
            .'<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
            .'<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>'
            .'</cellXfs>'
            .'<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
            .'</styleSheet>';

        $styleIds = [
            'bold' => 1,
            'header' => 2,
            'money' => 3,
            'total_money' => 4,
        ];

        $colLetter = function (int $index): string {
            $letter = '';
            for ($n = $index + 1; $n > 0; $n = intdiv($n - 1, 26)) {
                $letter = chr(65 + (($n - 1) % 26)).$letter;
            }

            return $letter;
        };

        $sheetXml = function (array $rows, array $widths) use ($styleIds, $colLetter): string {
            $cols = '';
            foreach ($widths as $idx => $width) {
                $cols .= '<col min="'.($idx + 1).'" max="'.($idx + 1).'" width="'.$width.'" customWidth="1"/>';
            }
            $body = '';
            foreach ($rows as $rIndex => $cells) {
                $excelRow = $rIndex + 1;
                $cellXml = '';
                foreach ($cells as $cIndex => $cell) {
                    $value = $cell[0];
                    $style = $cell[1] ?? null;
                    $sAttr = $style !== null && isset($styleIds[$style]) ? ' s="'.$styleIds[$style].'"' : '';
                    $ref = $colLetter($cIndex).$excelRow;
                    if (is_int($value) || is_float($value)) {
                        $cellXml .= '<c r="'.$ref.'"'.$sAttr.'><v>'.number_format((float) $value, 2, '.', '').'</v></c>';
                    } else {
                        $escaped = htmlspecialchars((string) $value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
                        $cellXml .= '<c r="'.$ref.'" t="inlineStr"'.$sAttr.'><is><t xml:space="preserve">'.$escaped.'</t></is></c>';
                    }
                }
                $body .= '<row r="'.$excelRow.'">'.$cellXml.'</row>';
            }

            return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                .'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                .'<cols>'.$cols.'</cols><sheetData>'.$body.'</sheetData></worksheet>';
        };

        $contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            .'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            .'<Default Extension="xml" ContentType="application/xml"/>'
            .'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            .'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            .'<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            .'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            .'</Types>';

        $rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            .'</Relationships>';

        $workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            .'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            .'<sheets>'
            .'<sheet name="Bank Payment Instruction" sheetId="1" r:id="rId1"/>'
            .'<sheet name="Exceptions" sheetId="2" r:id="rId2"/>'
            .'</sheets></workbook>';

        $workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            .'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
            .'<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            .'</Relationships>';

        $sheet1Widths = [26, 20, 24, 15, 14, 14, 16, 26, 24, 24];
        $sheet2Widths = [26, 20, 24, 15, 14, 14, 16, 42];

        $tmp = tempnam(sys_get_temp_dir(), 'bmi_');
        $zip = new \ZipArchive();
        $zip->open($tmp, \ZipArchive::CREATE | \ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', $contentTypes);
        $zip->addFromString('_rels/.rels', $rootRels);
        $zip->addFromString('xl/workbook.xml', $workbook);
        $zip->addFromString('xl/_rels/workbook.xml.rels', $workbookRels);
        $zip->addFromString('xl/styles.xml', $styles);
        $zip->addFromString('xl/worksheets/sheet1.xml', $sheetXml($sheet1, $sheet1Widths));
        $zip->addFromString('xl/worksheets/sheet2.xml', $sheetXml($sheet2, $sheet2Widths));
        $zip->close();

        $bytes = file_get_contents($tmp);
        @unlink($tmp);

        return $bytes === false ? '' : $bytes;
    }
}
