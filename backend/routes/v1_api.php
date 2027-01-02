<?php

use App\Http\Controllers\AuditController;
use App\Http\Controllers\BusinessController;
use App\Http\Controllers\CatalogController;
use App\Http\Controllers\CustomerController;
use App\Http\Controllers\CustomerRecordsController;
use App\Http\Controllers\CustomerDepositController;
use App\Http\Controllers\CustomerInvoiceController;
use App\Http\Controllers\CustomerPaymentController;
use App\Http\Controllers\CustomerReceiptController;
use App\Http\Controllers\CustomerSessionController;
use App\Http\Controllers\CustomerVirtualLedgerController;
use App\Http\Controllers\DebitCustomerController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DepartmentController;
use App\Http\Controllers\StaffActivityController;
use App\Http\Controllers\StaffPaymentController;
use App\Http\Controllers\StaffDashboardController;
use App\Http\Controllers\StaffEngagementController;
use App\Http\Controllers\StaffDocumentController;
use App\Http\Controllers\ExpenseController;
use App\Http\Controllers\ExpiryController;
use App\Http\Controllers\FinanceController;
use App\Http\Controllers\FinancialAuditController;
use App\Http\Controllers\FinancialReportController;
use App\Http\Controllers\StockAuditController;
use App\Http\Controllers\AccountController;
use App\Http\Controllers\AccountingController;
use App\Http\Controllers\AccountingPeriodController;
use App\Http\Controllers\BankReconciliationController;
use App\Http\Controllers\BudgetController;
use App\Http\Controllers\AccountingDashboardController;
use App\Http\Controllers\FixedAssetController;
use App\Http\Controllers\JournalController;
use App\Http\Controllers\PettyCashController;
use App\Http\Controllers\ReportPackController;
use App\Http\Controllers\IncomeController;
use App\Http\Controllers\InventoryController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\PerformanceController;
use App\Http\Controllers\PosController;
use App\Http\Controllers\PosInvoiceController;
use App\Http\Controllers\PowerController;
use App\Http\Controllers\PrinterController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\ProductProfitAnalysisController;
use App\Http\Controllers\ProductUnitController;
use App\Http\Controllers\PurchasingController;
use App\Http\Controllers\ReportController;
use App\Http\Controllers\ReportRunController;
use App\Http\Controllers\ResourceAllocationController;
use App\Http\Controllers\RiskController;
use App\Http\Controllers\SalesController;
use App\Http\Controllers\SaleSessionController;
use App\Http\Controllers\SearchController;
use App\Http\Controllers\SettingsController;
use App\Http\Controllers\ShiftController;
use App\Http\Controllers\HrController;
use App\Http\Controllers\StaffController;
use App\Http\Controllers\StaffBankAccountController;
use App\Http\Controllers\StaffEodController;
use App\Http\Controllers\SubscriptionController;
use App\Http\Controllers\SubscriptionInvoiceController;
use App\Http\Controllers\StoreController;
use App\Http\Controllers\SupplierController;
use App\Http\Controllers\SupplierPayableController;
use App\Http\Controllers\SupplierReportController;
use App\Http\Controllers\UserController;
use App\Http\Controllers\VaultController;
use App\Http\Controllers\WalletController;
use Illuminate\Support\Facades\Route;

// Business & active context.
Route::get('/business/context', [BusinessController::class, 'context']);
Route::get('/businesses', [BusinessController::class, 'listBusinesses']);
Route::post('/businesses', [BusinessController::class, 'storeBusiness']);
Route::post('/businesses/{business}/plan', [BusinessController::class, 'assignPlan'])->whereNumber('business');
Route::post('/business/switch-branch', [BusinessController::class, 'switchBranch']);
Route::get('/branches/summary', [BusinessController::class, 'branchesSummary']);
Route::get('/branches', [BusinessController::class, 'branches']);
Route::post('/branches', [BusinessController::class, 'storeBranch']);
Route::put('/branches/{branch}', [BusinessController::class, 'updateBranch'])->whereNumber('branch');
Route::put('/branches/{branch}/gps', [BusinessController::class, 'updateBranchGps'])->whereNumber('branch');
Route::delete('/branches/{branch}', [BusinessController::class, 'destroyBranch'])->whereNumber('branch');

// Platform user directory (Super Admin only).
Route::get('/users', [UserController::class, 'index']);
Route::post('/users/{user}/reset-password', [UserController::class, 'resetPassword'])->whereNumber('user');
Route::post('/users/{user}/toggle-active', [UserController::class, 'toggleActive'])->whereNumber('user');

// Wallet & subscription.
Route::get('/wallet', [WalletController::class, 'show']);
Route::get('/wallet/transactions', [WalletController::class, 'transactions']);
Route::get('/subscription', [SubscriptionController::class, 'show']);
Route::get('/subscription/plans', [SubscriptionController::class, 'plans']);
Route::post('/subscription/plans', [SubscriptionController::class, 'storePlan']);
Route::put('/subscription/plans/{plan}', [SubscriptionController::class, 'updatePlan'])->whereNumber('plan');
Route::delete('/subscription/plans/{plan}', [SubscriptionController::class, 'destroyPlan'])->whereNumber('plan');

// Resource allocation (business admin) & subscription invoices.
Route::get('/subscription/allocation', [ResourceAllocationController::class, 'show']);
Route::put('/subscription/allocation', [ResourceAllocationController::class, 'update']);
Route::get('/subscription/invoices', [SubscriptionInvoiceController::class, 'mine']);

// Platform invoices (Super Admin).
Route::get('/invoices', [SubscriptionInvoiceController::class, 'index']);
Route::post('/invoices/generate', [SubscriptionInvoiceController::class, 'generate']);
Route::get('/invoices/{invoice}', [SubscriptionInvoiceController::class, 'show'])->whereNumber('invoice');
Route::post('/invoices/{invoice}/mark-paid', [SubscriptionInvoiceController::class, 'markPaid'])->whereNumber('invoice');
Route::post('/invoices/{invoice}/mark-unpaid', [SubscriptionInvoiceController::class, 'markUnpaid'])->whereNumber('invoice');

// Dashboard.
Route::get('/dashboard', [DashboardController::class, 'show']);

// Catalog lookups.
Route::get('/catalog/overview', [CatalogController::class, 'overview']);
Route::get('/product-categories', [CatalogController::class, 'categories']);
Route::post('/product-categories', [CatalogController::class, 'storeCategory']);
Route::put('/product-categories/{category}', [CatalogController::class, 'updateCategory'])->whereNumber('category');
Route::delete('/product-categories/{category}', [CatalogController::class, 'destroyCategory'])->whereNumber('category');
Route::get('/product-brands', [CatalogController::class, 'brands']);
Route::post('/product-brands', [CatalogController::class, 'storeBrand']);
Route::put('/product-brands/{brand}', [CatalogController::class, 'updateBrand'])->whereNumber('brand');
Route::delete('/product-brands/{brand}', [CatalogController::class, 'destroyBrand'])->whereNumber('brand');

// Products.
Route::get('/products', [ProductController::class, 'index']);
Route::post('/products', [ProductController::class, 'store'])->middleware('idempotent');
Route::post('/products/import', [ProductController::class, 'import']);
Route::get('/products/{product}', [ProductController::class, 'show'])->whereNumber('product');
Route::post('/products/{product}/price-request', [ProductController::class, 'priceRequest'])->whereNumber('product');
Route::put('/products/{product}', [ProductController::class, 'update'])->whereNumber('product');
Route::delete('/products/{product}', [ProductController::class, 'destroy'])->whereNumber('product');
Route::post('/products/{product}/barcodes', [ProductController::class, 'addBarcode'])->whereNumber('product');
Route::delete('/products/{product}/barcodes/{barcode}', [ProductController::class, 'removeBarcode'])->whereNumber('product');
Route::get('/products/{product}/units', [ProductUnitController::class, 'index'])->whereNumber('product');
Route::post('/products/{product}/units', [ProductUnitController::class, 'store'])->middleware('idempotent')->whereNumber('product');
Route::put('/products/{product}/units/{unit}', [ProductUnitController::class, 'update'])->whereNumber('product')->whereNumber('unit');
Route::delete('/products/{product}/units/{unit}', [ProductUnitController::class, 'destroy'])->whereNumber('product')->whereNumber('unit');

// Staff.
// Mini HR module.
Route::get('/hr/overview', [HrController::class, 'overview']);
Route::get('/hr/employees', [HrController::class, 'employees']);
Route::get('/hr/employees/{user}', [HrController::class, 'employee'])->whereNumber('user');
Route::put('/hr/employees/{user}/profile', [HrController::class, 'updateProfile'])->whereNumber('user');
Route::post('/hr/employees/{user}/documents', [HrController::class, 'uploadDocument'])->whereNumber('user');
Route::delete('/hr/documents/{document}', [HrController::class, 'deleteDocument'])->whereNumber('document');
Route::get('/hr/attendance', [HrController::class, 'attendance']);
Route::get('/hr/attendance/summary', [HrController::class, 'attendanceSummary']);
Route::post('/hr/attendance/check-in', [HrController::class, 'checkIn']);
Route::post('/hr/attendance/check-out', [HrController::class, 'checkOut']);
Route::get('/attendance/time-plans', [App\Http\Controllers\AttendanceTimePlanController::class, 'index']);
Route::get('/attendance/time-plans/mine', [App\Http\Controllers\AttendanceTimePlanController::class, 'myPlan']);
Route::post('/attendance/time-plans', [App\Http\Controllers\AttendanceTimePlanController::class, 'store']);
Route::put('/attendance/time-plans/{plan}', [App\Http\Controllers\AttendanceTimePlanController::class, 'update'])->whereNumber('plan');
Route::post('/attendance/time-plans/{plan}/toggle', [App\Http\Controllers\AttendanceTimePlanController::class, 'toggle'])->whereNumber('plan');
Route::post('/attendance/time-plans/{plan}/default', [App\Http\Controllers\AttendanceTimePlanController::class, 'setDefault'])->whereNumber('plan');
Route::post('/attendance/time-plans/assign', [App\Http\Controllers\AttendanceTimePlanController::class, 'assign']);
Route::get('/attendance/time-plans/history', [App\Http\Controllers\AttendanceTimePlanController::class, 'history']);
Route::get('/hr/leave-types', [HrController::class, 'leaveTypes']);
Route::post('/hr/leave-types', [HrController::class, 'storeLeaveType']);
Route::put('/hr/leave-types/{type}', [HrController::class, 'updateLeaveType'])->whereNumber('type');
Route::delete('/hr/leave-types/{type}', [HrController::class, 'deleteLeaveType'])->whereNumber('type');
Route::post('/hr/leave/seed-balances', [HrController::class, 'seedBalances']);
Route::get('/hr/leave-requests', [HrController::class, 'leaveRequests']);
Route::get('/hr/leave-requests/summary', [HrController::class, 'leaveSummary']);
Route::post('/hr/leave-requests', [HrController::class, 'requestLeave']);
Route::post('/hr/leave-requests/{leave}/approve', [HrController::class, 'approveLeave'])->whereNumber('leave');
Route::post('/hr/leave-requests/{leave}/reject', [HrController::class, 'rejectLeave'])->whereNumber('leave');
Route::get('/hr/payroll/runs', [HrController::class, 'payrollRuns']);
Route::get('/hr/payroll/summary', [HrController::class, 'payrollSummary']);
Route::get('/hr/salary-adjustments', [HrController::class, 'salaryAdjustments']);
Route::post('/hr/salary-adjustments', [HrController::class, 'storeSalaryAdjustment']);
Route::delete('/hr/salary-adjustments/{adjustment}', [HrController::class, 'deleteSalaryAdjustment'])->whereNumber('adjustment');
Route::post('/hr/salary-adjustments/{adjustment}/approve', [HrController::class, 'approveSalaryAdjustment'])->whereNumber('adjustment');
Route::post('/hr/salary-adjustments/{adjustment}/reject', [HrController::class, 'rejectSalaryAdjustment'])->whereNumber('adjustment');
Route::post('/hr/payroll/runs', [HrController::class, 'generatePayroll']);
Route::get('/hr/payroll/runs/{run}', [HrController::class, 'payrollRun'])->whereNumber('run');
Route::post('/hr/payroll/runs/{run}/verify', [HrController::class, 'verifyPayroll'])->whereNumber('run');
Route::post('/hr/payroll/runs/{run}/approve', [HrController::class, 'approvePayroll'])->whereNumber('run');
Route::get('/hr/payroll/payslips/{line}', [HrController::class, 'payslip'])->whereNumber('line');
Route::get('/hr/payroll/employees/{user}/payslip', [HrController::class, 'employeePayslip'])->whereNumber('user');

Route::get('/staff-bank-accounts', [StaffBankAccountController::class, 'index']);
Route::post('/staff-bank-accounts', [StaffBankAccountController::class, 'store']);
Route::put('/staff-bank-accounts/{account}', [StaffBankAccountController::class, 'update'])->whereNumber('account');
Route::post('/staff-bank-accounts/{account}/verify', [StaffBankAccountController::class, 'verify'])->whereNumber('account');
Route::post('/staff-bank-accounts/{account}/reject', [StaffBankAccountController::class, 'reject'])->whereNumber('account');
Route::post('/staff-bank-accounts/{account}/deactivate', [StaffBankAccountController::class, 'deactivate'])->whereNumber('account');
Route::get('/staff-bank-accounts/instruction', [StaffBankAccountController::class, 'instruction']);
Route::get('/staff-bank-accounts/instruction.xlsx', [StaffBankAccountController::class, 'instructionExcel']);
Route::get('/staff-bank-accounts/exports', [StaffBankAccountController::class, 'exports']);

Route::get('/staff', [StaffController::class, 'index']);
Route::get('/staff/summary', [StaffController::class, 'summary']);
Route::get('/staff/dashboard', [StaffDashboardController::class, 'index']);
Route::post('/staff', [StaffController::class, 'store'])->middleware('idempotent');
Route::get('/staff/roles', [StaffController::class, 'roles']);
Route::post('/staff/roles', [StaffController::class, 'createRole']);
Route::get('/staff/permissions', [StaffController::class, 'permissions']);
Route::get('/staff/activity', [StaffController::class, 'activity']);
Route::get('/staff/sessions', [StaffController::class, 'sessions']);
Route::get('/staff/eod', [StaffEodController::class, 'show']);
Route::post('/staff/eod/note', [StaffEodController::class, 'saveNote']);
Route::get('/staff/eod/staff', [StaffEodController::class, 'staff']);
Route::get('/staff/{staff}/payments', [StaffPaymentController::class, 'index'])->whereNumber('staff');
Route::get('/staff/{staff}/payments/summary', [StaffPaymentController::class, 'summary'])->whereNumber('staff');
Route::delete('/staff/sessions/{session}', [StaffController::class, 'revokeSession'])->whereNumber('session');
Route::get('/staff/{staff}', [StaffController::class, 'show'])->whereNumber('staff');
Route::put('/staff/{staff}', [StaffController::class, 'update'])->whereNumber('staff');
Route::get('/staff/{staff}/permissions', [StaffController::class, 'staffPermissions'])->whereNumber('staff');
Route::put('/staff/{staff}/permissions', [StaffController::class, 'syncPermissions'])->whereNumber('staff');
Route::post('/staff/{staff}/toggle', [StaffController::class, 'toggle'])->whereNumber('staff');
Route::put('/staff/{staff}/department', [StaffController::class, 'changeDepartment'])->whereNumber('staff');
Route::get('/staff/documents/all', [StaffDocumentController::class, 'allDocuments']);
Route::get('/staff/documents/summary', [StaffDocumentController::class, 'summary']);
Route::get('/staff/{staff}/documents', [StaffDocumentController::class, 'index'])->whereNumber('staff');
Route::post('/staff/{staff}/documents', [StaffDocumentController::class, 'store'])->whereNumber('staff');
Route::delete('/staff/documents/{document}', [StaffDocumentController::class, 'destroy'])->whereNumber('document');

// Staff engagement: announcements, queries, tasks and comments.
Route::get('/staff/engagement/announcements', [StaffEngagementController::class, 'announcements']);
Route::get('/staff/engagement/announcements/summary', [StaffEngagementController::class, 'announcementsSummary']);
Route::post('/staff/engagement/announcements', [StaffEngagementController::class, 'createAnnouncement']);
Route::get('/staff/engagement/queries', [StaffEngagementController::class, 'queries']);
Route::post('/staff/engagement/queries', [StaffEngagementController::class, 'createQuery']);
Route::post('/staff/engagement/queries/{query}/respond', [StaffEngagementController::class, 'respondQuery'])->whereNumber('query');
Route::get('/staff/engagement/tasks', [StaffEngagementController::class, 'tasks']);
Route::post('/staff/engagement/tasks', [StaffEngagementController::class, 'createTask']);
Route::post('/staff/engagement/tasks/{task}/submit', [StaffEngagementController::class, 'submitTask'])->whereNumber('task');
Route::post('/staff/engagement/tasks/{task}/review', [StaffEngagementController::class, 'reviewTask'])->whereNumber('task');
Route::get('/staff/engagement/comments', [StaffEngagementController::class, 'comments']);
Route::post('/staff/engagement/comments', [StaffEngagementController::class, 'createComment']);
Route::post('/staff/engagement/comments/{comment}/respond', [StaffEngagementController::class, 'respondComment'])->whereNumber('comment');
Route::post('/staff/engagement/comments/{comment}/read', [StaffEngagementController::class, 'markCommentRead'])->whereNumber('comment');

// Staff sales / shifts activity.
Route::get('/staff/activity/summary', [StaffActivityController::class, 'summary']);
Route::get('/staff/activity/sales', [StaffActivityController::class, 'sales']);
Route::get('/staff/activity/shifts', [StaffActivityController::class, 'shifts']);
Route::get('/staff/activity/sessions', [StaffActivityController::class, 'sessions']);

// Customers & credit ledger.
Route::get('/customers', [CustomerController::class, 'index']);
Route::get('/customers/summary', [CustomerController::class, 'summary']);
Route::get('/customer-records/payments', [CustomerRecordsController::class, 'payments']);
Route::get('/customer-records/deposits', [CustomerRecordsController::class, 'deposits']);
Route::get('/customer-records/receipts', [CustomerRecordsController::class, 'receipts']);
Route::get('/customer-records/refunds', [CustomerRecordsController::class, 'refunds']);
Route::post('/debit-customer', [DebitCustomerController::class, 'store'])->middleware('idempotent');
Route::get('/customer-records/ledger', [CustomerRecordsController::class, 'ledger']);
Route::get('/customer-records/ledger-stats', [CustomerRecordsController::class, 'ledgerStats']);
Route::get('/customer-virtual-ledgers', [CustomerVirtualLedgerController::class, 'index']);
Route::get('/customer-virtual-ledgers/{virtualLedger}', [CustomerVirtualLedgerController::class, 'show'])->whereNumber('virtualLedger');
Route::post('/customer-virtual-ledgers', [CustomerVirtualLedgerController::class, 'store'])->middleware('idempotent');
Route::delete('/customer-virtual-ledgers/{virtualLedger}', [CustomerVirtualLedgerController::class, 'destroy'])->whereNumber('virtualLedger');
Route::get('/customers/dashboard', [CustomerController::class, 'dashboard']);
Route::post('/customers', [CustomerController::class, 'store'])->middleware('idempotent');
Route::get('/customers/{customer}/statement', [CustomerController::class, 'statement'])->whereNumber('customer');
Route::get('/customers/{customer}/purchases', [CustomerController::class, 'purchases'])->whereNumber('customer');
Route::get('/customers/{customer}/payments', [CustomerController::class, 'payments'])->whereNumber('customer');
Route::get('/customers/{customer}/ledger', [CustomerController::class, 'ledger'])->whereNumber('customer');
Route::get('/customers/{customer}/sessions', [CustomerController::class, 'sessions'])->whereNumber('customer');
Route::get('/customers/{customer}', [CustomerController::class, 'show'])->whereNumber('customer');
Route::put('/customers/{customer}', [CustomerController::class, 'update'])->whereNumber('customer');
Route::post('/customer-payments', [CustomerPaymentController::class, 'store'])->middleware('idempotent');
Route::post('/customer-payments/{payment}/confirm', [CustomerPaymentController::class, 'confirm'])->whereNumber('payment');

// Customer deposits (prepaid funds with dedicated ledger, requires an open session).
Route::get('/customer-deposits/summary', [CustomerDepositController::class, 'summary']);
Route::get('/customer-deposits/session-summary', [CustomerDepositController::class, 'sessionSummary']);
Route::get('/customer-deposits/ledger', [CustomerDepositController::class, 'ledger']);
Route::get('/customer-deposits', [CustomerDepositController::class, 'index']);
Route::post('/customer-deposits', [CustomerDepositController::class, 'store'])->middleware('idempotent');
Route::get('/customer-deposits/{deposit}', [CustomerDepositController::class, 'show'])->whereNumber('deposit');
Route::post('/customer-deposits/{deposit}/receipt', [CustomerDepositController::class, 'receipt'])->middleware('idempotent')->whereNumber('deposit');
Route::post('/customer-deposits/{deposit}/deduct', [CustomerDepositController::class, 'deduct'])->middleware('idempotent')->whereNumber('deposit');
Route::post('/customer-deposits/{deposit}/refund', [CustomerDepositController::class, 'refund'])->middleware('idempotent')->whereNumber('deposit');

// Customer sessions, invoices and receipts.
Route::get('/customer-sessions', [CustomerSessionController::class, 'index']);
Route::post('/customer-sessions', [CustomerSessionController::class, 'store'])->middleware('idempotent');
Route::get('/customer-sessions/{session}/eligible-items', [CustomerSessionController::class, 'eligibleItems'])->whereNumber('session');
Route::get('/customer-sessions/{session}', [CustomerSessionController::class, 'show'])->whereNumber('session');
Route::post('/customer-sessions/{session}/items', [CustomerSessionController::class, 'attach'])->whereNumber('session');
Route::delete('/customer-sessions/{session}/items/{item}', [CustomerSessionController::class, 'detach'])->whereNumber('session')->whereNumber('item');
Route::post('/customer-sessions/{session}/close', [CustomerSessionController::class, 'close'])->whereNumber('session');
Route::post('/customer-sessions/{session}/reopen', [CustomerSessionController::class, 'reopen'])->whereNumber('session');
Route::post('/customer-sessions/{session}/cancel', [CustomerSessionController::class, 'cancel'])->whereNumber('session');
Route::get('/customer-sessions/{session}/report', [CustomerSessionController::class, 'report'])->whereNumber('session');

Route::get('/customer-invoices', [CustomerInvoiceController::class, 'index']);
Route::get('/customer-invoices/eligible-credits', [CustomerInvoiceController::class, 'eligibleCredits']);
Route::post('/customer-invoices', [CustomerInvoiceController::class, 'store'])->middleware('idempotent');
Route::get('/customer-invoices/{invoice}', [CustomerInvoiceController::class, 'show'])->whereNumber('invoice');
Route::post('/customer-invoices/{invoice}/void', [CustomerInvoiceController::class, 'void'])->whereNumber('invoice');
Route::get('/customer-invoices/{invoice}/document', [CustomerInvoiceController::class, 'document'])->whereNumber('invoice');

Route::get('/customer-receipts/{receipt}', [CustomerReceiptController::class, 'show'])->whereNumber('receipt');
Route::get('/customer-receipts/{receipt}/document', [CustomerReceiptController::class, 'document'])->whereNumber('receipt');

// Suppliers.
Route::get('/suppliers', [SupplierController::class, 'index']);
Route::get('/suppliers/summary', [SupplierController::class, 'summary']);
Route::get('/suppliers/dashboard', [SupplierController::class, 'dashboard']);
Route::get('/suppliers/report', [SupplierReportController::class, 'index']);
Route::post('/suppliers', [SupplierController::class, 'store'])->middleware('idempotent');
Route::get('/suppliers/{supplier}/purchases', [SupplierController::class, 'purchases'])->whereNumber('supplier');
Route::get('/suppliers/{supplier}/payments', [SupplierController::class, 'payments'])->whereNumber('supplier');
Route::get('/suppliers/{supplier}/ledger', [SupplierPayableController::class, 'ledger'])->whereNumber('supplier');
Route::get('/purchasing/orders/{order}/payments', [SupplierPayableController::class, 'poPayments'])->whereNumber('order');
Route::get('/purchasing/orders/{order}/ledger', [SupplierPayableController::class, 'poLedger'])->whereNumber('order');
Route::post('/suppliers/{supplier}/toggle', [SupplierController::class, 'toggle'])->whereNumber('supplier');
Route::get('/suppliers/{supplier}/statement', [SupplierPayableController::class, 'statement'])->whereNumber('supplier');
Route::get('/suppliers/{supplier}/payable-sheet', [SupplierPayableController::class, 'payableSheet'])->whereNumber('supplier');

// Supplier payables: invoices, part-payments, receipts, credit notes.
Route::get('/supplier-invoices', [SupplierPayableController::class, 'invoices']);
Route::get('/supplier-invoices/purchase-items', [SupplierPayableController::class, 'purchaseItems']);
Route::post('/supplier-invoices', [SupplierPayableController::class, 'createInvoice']);
Route::get('/supplier-invoices/{invoice}', [SupplierPayableController::class, 'showInvoice'])->whereNumber('invoice');
Route::post('/supplier-invoices/{invoice}/submit', [SupplierPayableController::class, 'submitInvoice'])->whereNumber('invoice');
Route::post('/supplier-invoices/{invoice}/approve', [SupplierPayableController::class, 'approveInvoice'])->whereNumber('invoice');
Route::post('/supplier-invoices/{invoice}/reject', [SupplierPayableController::class, 'rejectInvoice'])->whereNumber('invoice');
Route::get('/supplier-invoices/{invoice}/document', [SupplierPayableController::class, 'invoiceDocument'])->whereNumber('invoice');
Route::get('/supplier-invoices/{invoice}/payments', [SupplierPayableController::class, 'invoicePayments'])->whereNumber('invoice');

Route::get('/supplier-payments', [SupplierPayableController::class, 'payments']);
Route::post('/supplier-payments', [SupplierPayableController::class, 'recordPayment'])->middleware('idempotent');
Route::get('/supplier-payments/{payment}', [SupplierPayableController::class, 'showPayment'])->whereNumber('payment');
Route::post('/supplier-payments/{payment}/allocate', [SupplierPayableController::class, 'allocate'])->whereNumber('payment');
Route::post('/supplier-payments/{payment}/confirm', [SupplierPayableController::class, 'confirmPayment'])->whereNumber('payment');
Route::post('/supplier-payments/{payment}/reject', [SupplierPayableController::class, 'rejectPayment'])->whereNumber('payment');
Route::get('/supplier-receipts/{receipt}/document', [SupplierPayableController::class, 'receiptDocument'])->whereNumber('receipt');

Route::get('/supplier-credit-notes', [SupplierPayableController::class, 'creditNotes']);
Route::post('/supplier-credit-notes', [SupplierPayableController::class, 'createCreditNote']);
Route::post('/supplier-credit-notes/{note}/approve', [SupplierPayableController::class, 'approveCreditNote'])->whereNumber('note');
Route::get('/suppliers/{supplier}', [SupplierController::class, 'show'])->whereNumber('supplier');
Route::put('/suppliers/{supplier}', [SupplierController::class, 'update'])->whereNumber('supplier');

// Expenses.
Route::get('/expenses', [ExpenseController::class, 'index']);
Route::post('/expenses', [ExpenseController::class, 'create'])->middleware('idempotent');
Route::get('/expenses/dashboard', [ExpenseController::class, 'dashboard']);
Route::get('/expenses/categories', [ExpenseController::class, 'categories']);
Route::post('/expenses/categories', [ExpenseController::class, 'storeCategory']);
Route::get('/expenses/approvals', [ExpenseController::class, 'approvals']);
Route::post('/expenses/{expense}/decision', [ExpenseController::class, 'decide'])->whereNumber('expense');

// Departments (everyone can view; only the store manager can manage).
Route::get('/departments', [DepartmentController::class, 'index']);
Route::post('/departments', [DepartmentController::class, 'store'])->middleware('idempotent');
Route::put('/departments/{department}', [DepartmentController::class, 'update'])->middleware('idempotent')->whereNumber('department');
Route::delete('/departments/{department}', [DepartmentController::class, 'destroy'])->whereNumber('department');
Route::post('/departments/{department}/toggle', [DepartmentController::class, 'toggle'])->whereNumber('department');
Route::get('/departments/{department}/products', [DepartmentController::class, 'products'])->whereNumber('department');
Route::get('/departments/{department}/transactions', [DepartmentController::class, 'transactions'])->whereNumber('department');

// Shifts.
Route::get('/shifts/history/summary', [ShiftController::class, 'historySummary']);
Route::get('/shifts', [ShiftController::class, 'history']);
Route::get('/shifts/config', [ShiftController::class, 'config']);
Route::put('/shifts/config', [ShiftController::class, 'setConfig']);
Route::get('/shifts/branch-settings', [ShiftController::class, 'branchSettings']);
Route::put('/shifts/branch-settings', [ShiftController::class, 'setBranchSetting']);
Route::get('/shifts/current', [ShiftController::class, 'current']);
Route::post('/shifts/open', [ShiftController::class, 'open'])->middleware('idempotent');
Route::post('/shifts/close', [ShiftController::class, 'close'])->middleware('idempotent');
Route::post('/shifts/reconcile', [ShiftController::class, 'reconcile']);
Route::get('/shifts/{shift}', [ShiftController::class, 'show'])->whereNumber('shift');
Route::post('/shifts/{shift}/movements', [ShiftController::class, 'storeMovement'])->middleware('idempotent')->whereNumber('shift');
// Sale sessions (a sales rep opens/closes a sale within an open shift).
Route::get('/sale-sessions', [SaleSessionController::class, 'index']);
Route::get('/sale-sessions/current', [SaleSessionController::class, 'current']);
Route::get('/sale-sessions/stock-count-template', [SaleSessionController::class, 'stockTemplate']);
Route::post('/sale-sessions/open', [SaleSessionController::class, 'open'])->middleware('idempotent');
Route::post('/sale-sessions/{saleSession}/close', [SaleSessionController::class, 'close'])->middleware('idempotent')->whereNumber('saleSession');
Route::get('/sale-sessions/{saleSession}/stock-report', [SaleSessionController::class, 'stockReport'])->whereNumber('saleSession');
Route::post('/sale-sessions/{saleSession}/stock-counts/{stockCount}/post-adjustments', [SaleSessionController::class, 'postStockAdjustments'])
    ->middleware('idempotent')
    ->whereNumber('saleSession')
    ->whereNumber('stockCount');
Route::get('/sale-sessions/{saleSession}', [SaleSessionController::class, 'show'])->whereNumber('saleSession');

// Inventory.
Route::get('/inventory/dashboard', [InventoryController::class, 'dashboard']);
Route::get('/inventory/levels', [InventoryController::class, 'levels']);
Route::get('/inventory/movements', [InventoryController::class, 'movements']);
Route::get('/inventory/trace/{product}', [InventoryController::class, 'trace'])->whereNumber('product');
Route::post('/inventory/adjustments', [InventoryController::class, 'adjust'])->middleware('idempotent');
Route::get('/inventory/adjustments', [InventoryController::class, 'adjustments']);
Route::get('/inventory/transfers', [InventoryController::class, 'transfers']);
Route::post('/inventory/transfers', [InventoryController::class, 'transfer'])->middleware('idempotent');
Route::get('/inventory/goods-received', [InventoryController::class, 'goodsReceivedList']);
Route::post('/inventory/goods-received', [InventoryController::class, 'goodsReceived'])->middleware('idempotent');
Route::get('/inventory/damaged', [InventoryController::class, 'damaged']);
Route::get('/inventory/expired', [InventoryController::class, 'expired']);
Route::get('/inventory/batches', [InventoryController::class, 'batches']);
Route::get('/inventory/approvals', [InventoryController::class, 'approvals']);
Route::post('/inventory/approvals/{adjustment}', [InventoryController::class, 'approve'])->whereNumber('adjustment');

// Three-vault inventory (POS/SALE, Store, Expired/Damaged/Others).
Route::get('/vaults/dashboard', [VaultController::class, 'dashboard']);
Route::get('/vaults/transfers', [VaultController::class, 'transfers']);
Route::post('/vaults/transfers', [VaultController::class, 'requestTransfer'])->middleware('idempotent');
Route::post('/vaults/transfers/{transfer}/decide', [VaultController::class, 'decideTransfer'])->whereNumber('transfer');

// Expiry.
Route::get('/expiry/dashboard', [ExpiryController::class, 'dashboard']);
Route::get('/expiry/items', [ExpiryController::class, 'items']);
Route::get('/expiry/buckets', [ExpiryController::class, 'buckets']);

// Point of sale.
Route::get('/pos/search', [PosController::class, 'search']);
Route::get('/pos/barcode/{barcode}', [PosController::class, 'barcode']);
Route::get('/pos/cart', [PosController::class, 'getCart']);
Route::post('/pos/cart/items', [PosController::class, 'addItem']);
Route::post('/pos/cart/customer', [PosController::class, 'setCustomer']);
Route::put('/pos/cart/items/{line}', [PosController::class, 'updateItem'])->whereNumber('line');
Route::delete('/pos/cart/items/{line}', [PosController::class, 'removeItem'])->whereNumber('line');
Route::post('/pos/sales/initialize', [PosController::class, 'initialize']);
Route::post('/pos/sales/charge', [PosController::class, 'charge'])->middleware('idempotent');
Route::post('/pos/sales/{sale}/receipt', [PosController::class, 'uploadReceipt'])->whereNumber('sale');
    Route::post('/pos/sales/hold', [PosController::class, 'hold']);
    Route::get('/pos/sales/held', [PosController::class, 'held']);
    Route::post('/pos/sales/resume', [PosController::class, 'resume']);
Route::get('/pos/invoices', [PosInvoiceController::class, 'index']);
Route::post('/pos/invoices', [PosInvoiceController::class, 'store']);
Route::get('/pos/invoices/{invoice}', [PosInvoiceController::class, 'show'])->whereNumber('invoice');
Route::get('/pos/invoices/{invoice}/document', [PosInvoiceController::class, 'document'])->whereNumber('invoice');
Route::post('/pos/invoices/{invoice}/approve', [PosInvoiceController::class, 'approve'])->whereNumber('invoice');
Route::post('/pos/invoices/{invoice}/reject', [PosInvoiceController::class, 'reject'])->whereNumber('invoice');
Route::get('/pos/receipts/{reference}', [PosController::class, 'receipt']);
Route::get('/pos/sale-receipts/{receipt}', [PosController::class, 'saleReceipt'])->whereNumber('receipt');
Route::get('/pos/payments', [PosController::class, 'payments']);
Route::get('/pos/payments/{payment}', [PosController::class, 'payment'])->whereNumber('payment');
Route::get('/pos/sales/{sale}/payments', [PosController::class, 'salePayments'])->whereNumber('sale');
Route::get('/pos/sales/{sale}/receipts', [PosController::class, 'saleReceipts'])->whereNumber('sale');

// Sales management & refunds.
Route::get('/sales', [SalesController::class, 'index']);
Route::get('/sales/profit-analysis', [ProductProfitAnalysisController::class, 'index']);
Route::get('/sales/{sale}', [SalesController::class, 'show'])->whereNumber('sale');
Route::post('/sales/{sale}/cancel', [SalesController::class, 'cancel'])->whereNumber('sale')->middleware('idempotent');
Route::post('/sales/{sale}/refund', [SalesController::class, 'refund'])->whereNumber('sale')->middleware('idempotent');

// Central store / warehouse.
Route::get('/store', [StoreController::class, 'show']);
Route::get('/store/stock', [StoreController::class, 'stock']);
Route::post('/store/receive', [StoreController::class, 'receive'])->middleware('idempotent');
Route::get('/store/receipts', [StoreController::class, 'receipts']);
Route::post('/store/requests', [StoreController::class, 'requestStock'])->middleware('idempotent');
Route::get('/store/requests', [StoreController::class, 'requisitions']);
Route::get('/store/requests/{requisition}', [StoreController::class, 'requisition'])->whereNumber('requisition');
Route::post('/store/requests/{requisition}/approve', [StoreController::class, 'approve'])->whereNumber('requisition');
Route::post('/store/requests/{requisition}/reject', [StoreController::class, 'reject'])->whereNumber('requisition');
Route::get('/store/ledger', [StoreController::class, 'ledger']);
Route::get('/store/eod', [StoreController::class, 'eod']);

// Purchasing.
Route::get('/purchasing/summary', [PurchasingController::class, 'summary']);
Route::get('/purchasing/requisitions', [PurchasingController::class, 'requisitions']);
Route::post('/purchasing/requisitions', [PurchasingController::class, 'createRequisition'])->middleware('idempotent');
Route::get('/purchasing/orders', [PurchasingController::class, 'orders']);
Route::post('/purchasing/orders', [PurchasingController::class, 'createOrder'])->middleware('idempotent');
Route::post('/purchasing/orders/import', [PurchasingController::class, 'importOrders']);
Route::get('/purchasing/orders/{order}', [PurchasingController::class, 'order'])->whereNumber('order');
Route::post('/purchasing/orders/{order}/status', [PurchasingController::class, 'updateOrderStatus'])->whereNumber('order');
Route::post('/purchasing/orders/{order}/approve', [PurchasingController::class, 'approveOrder'])->whereNumber('order');
Route::post('/purchasing/orders/{order}/store-approve', [PurchasingController::class, 'approveStore'])->whereNumber('order');
Route::post('/purchasing/orders/{order}/evidences', [PurchasingController::class, 'evidences'])->whereNumber('order');
Route::get('/purchasing/invoices', [PurchasingController::class, 'invoices']);
Route::get('/purchasing/payments', [PurchasingController::class, 'payments']);
Route::get('/purchasing/returns', [PurchasingController::class, 'returns']);

// Finance.
Route::get('/finance/approvals', [FinanceController::class, 'approvals']);
Route::post('/finance/approvals/{approval}', [FinanceController::class, 'decide'])->whereNumber('approval');
Route::get('/finance/requests', [FinanceController::class, 'requests']);
Route::post('/finance/requests/{approval}/decide', [FinanceController::class, 'decideRequest'])->middleware('idempotent')->whereNumber('approval');
Route::put('/finance/settings', [FinanceController::class, 'updateSettings']);
Route::get('/finance/reconciliation', [FinanceController::class, 'reconciliation']);
Route::get('/finance/receivables-summary', [FinanceController::class, 'receivables']);
Route::get('/finance/payables-summary', [FinanceController::class, 'payables']);

// Electricity power tracker.
Route::get('/power/sources', [PowerController::class, 'sources']);
Route::post('/power/sources', [PowerController::class, 'storeSource']);
Route::put('/power/sources/{source}', [PowerController::class, 'updateSource'])->whereNumber('source');
Route::delete('/power/sources/{source}', [PowerController::class, 'destroySource'])->whereNumber('source');
Route::post('/power/logs/start', [PowerController::class, 'start']);
Route::post('/power/logs/{log}/stop', [PowerController::class, 'stop'])->whereNumber('log');
Route::put('/power/logs/{log}', [PowerController::class, 'correct'])->whereNumber('log');
Route::post('/power/logs/{log}/cancel', [PowerController::class, 'cancel'])->whereNumber('log');
Route::get('/power/logs', [PowerController::class, 'logs']);
Route::get('/power/today', [PowerController::class, 'today']);
Route::get('/power/daily', [PowerController::class, 'daily']);
Route::get('/power/daily/export', [PowerController::class, 'export']);

// Financial payment audits.
Route::get('/financial-audits', [FinancialAuditController::class, 'index']);
Route::post('/financial-audits', [FinancialAuditController::class, 'store'])->middleware('idempotent');
Route::get('/financial-audits/variances', [FinancialAuditController::class, 'variances']);
Route::get('/financial-audits/{audit}', [FinancialAuditController::class, 'show'])->whereNumber('audit');
Route::put('/financial-audits/{audit}/lines/{line}', [FinancialAuditController::class, 'review'])->middleware('idempotent')->whereNumber('audit')->whereNumber('line');
Route::post('/financial-audits/{audit}/submit', [FinancialAuditController::class, 'submit'])->whereNumber('audit');
Route::post('/financial-audits/{audit}/finalize', [FinancialAuditController::class, 'finalize'])->whereNumber('audit');
Route::post('/financial-audits/{audit}/cancel', [FinancialAuditController::class, 'cancel'])->whereNumber('audit');
Route::get('/financial-audits/{audit}/export', [FinancialAuditController::class, 'export'])->whereNumber('audit');

// Stock auditor reports.
Route::get('/audits', [StockAuditController::class, 'index']);
Route::post('/audits', [StockAuditController::class, 'store'])->middleware('idempotent');
Route::get('/audits/{audit}', [StockAuditController::class, 'show'])->whereNumber('audit');
Route::put('/audits/{audit}', [StockAuditController::class, 'update'])->whereNumber('audit');
Route::post('/audits/{audit}/submit', [StockAuditController::class, 'submit'])->whereNumber('audit');
Route::post('/audits/{audit}/execute', [StockAuditController::class, 'execute'])->middleware('idempotent')->whereNumber('audit');
Route::post('/audits/{audit}/cancel', [StockAuditController::class, 'cancel'])->whereNumber('audit');
Route::get('/audits/{audit}/export', [StockAuditController::class, 'export'])->whereNumber('audit');

// Accounting.
Route::get('/incomes', [IncomeController::class, 'index']);
Route::post('/incomes', [IncomeController::class, 'store'])->middleware('idempotent');
Route::post('/incomes/{income}/decide', [IncomeController::class, 'decide'])->whereNumber('income');
Route::get('/income-categories', [IncomeController::class, 'categories']);
Route::post('/income-categories', [IncomeController::class, 'storeCategory']);
// Accounting core: chart of accounts and double-entry journal.
Route::get('/accounts', [AccountController::class, 'index']);
Route::post('/accounts', [AccountController::class, 'store']);
Route::put('/accounts/{account}', [AccountController::class, 'update'])->whereNumber('account');
Route::get('/journal', [JournalController::class, 'index']);
Route::post('/journal', [JournalController::class, 'store']);
Route::get('/journal/trial-balance', [JournalController::class, 'trialBalance']);
Route::get('/journal/balance-sheet', [JournalController::class, 'balanceSheet']);
Route::get('/journal/profit-and-loss', [JournalController::class, 'profitAndLoss']);
Route::get('/journal/general-ledger', [JournalController::class, 'generalLedger']);
Route::get('/accounting-periods', [AccountingPeriodController::class, 'index']);
Route::get('/accounting-periods/checklist', [AccountingPeriodController::class, 'checklist']);
Route::post('/accounting-periods/checks/complete', [AccountingPeriodController::class, 'completeCheck']);
Route::post('/accounting-periods/checks/reopen', [AccountingPeriodController::class, 'reopenCheck']);
Route::post('/accounting-periods/checks/complete-all', [AccountingPeriodController::class, 'completeAllChecks']);
Route::get('/accounting-periods/events', [AccountingPeriodController::class, 'events']);
Route::post('/accounting-periods/close', [AccountingPeriodController::class, 'close']);
Route::post('/accounting-periods/reopen', [AccountingPeriodController::class, 'reopen']);
Route::get('/journal/accounts/{account}/ledger', [JournalController::class, 'accountLedger'])->whereNumber('account');
Route::get('/journal/{entry}', [JournalController::class, 'show'])->whereNumber('entry');
Route::post('/journal/{entry}/reverse', [JournalController::class, 'reverse'])->whereNumber('entry');

Route::get('/accounting/report-pack', [ReportPackController::class, 'show']);
Route::get('/accounting/dashboard', [AccountingDashboardController::class, 'index']);

// Fixed assets and depreciation.
Route::get('/fixed-assets', [FixedAssetController::class, 'index']);
Route::post('/fixed-assets', [FixedAssetController::class, 'store']);
Route::put('/fixed-assets/{asset}', [FixedAssetController::class, 'update'])->whereNumber('asset');
Route::post('/fixed-assets/{asset}/dispose', [FixedAssetController::class, 'dispose'])->whereNumber('asset');
Route::get('/fixed-assets/depreciation/preview', [FixedAssetController::class, 'preview']);
Route::get('/fixed-assets/depreciation/runs', [FixedAssetController::class, 'runs']);
Route::post('/fixed-assets/depreciation/run', [FixedAssetController::class, 'run']);

// Budget vs actual reporting.
Route::get('/budgets', [BudgetController::class, 'index']);
Route::get('/budgets/periods', [BudgetController::class, 'periods']);
Route::post('/budgets', [BudgetController::class, 'store']);
Route::delete('/budgets/{budget}', [BudgetController::class, 'destroy'])->whereNumber('budget');

// Bank reconciliation: accounts, statement lines and matching.
Route::get('/bank-reconciliation/accounts', [BankReconciliationController::class, 'index']);
Route::post('/bank-reconciliation/accounts', [BankReconciliationController::class, 'storeAccount']);
Route::put('/bank-reconciliation/accounts/{account}', [BankReconciliationController::class, 'updateAccount'])->whereNumber('account');
Route::get('/bank-reconciliation/statement-lines', [BankReconciliationController::class, 'statementLines']);
Route::post('/bank-reconciliation/accounts/{account}/lines', [BankReconciliationController::class, 'addLine'])->whereNumber('account');
Route::post('/bank-reconciliation/accounts/{account}/import', [BankReconciliationController::class, 'import'])->whereNumber('account');
Route::post('/bank-reconciliation/lines/{line}/match', [BankReconciliationController::class, 'match'])->whereNumber('line');
Route::post('/bank-reconciliation/lines/{line}/unmatch', [BankReconciliationController::class, 'unmatch'])->whereNumber('line');
Route::get('/bank-reconciliation/accounts/{account}/summary', [BankReconciliationController::class, 'summary'])->whereNumber('account');
Route::post('/bank-reconciliation/accounts/{account}/reconcile', [BankReconciliationController::class, 'reconcile'])->whereNumber('account');
Route::get('/bank-reconciliation/reconciliations', [BankReconciliationController::class, 'reconciliations']);

// Petty cash floats, movements and reconciliation.
Route::get('/petty-cash/accounts', [PettyCashController::class, 'index']);
Route::post('/petty-cash/accounts', [PettyCashController::class, 'storeAccount']);
Route::put('/petty-cash/accounts/{account}', [PettyCashController::class, 'updateAccount'])->whereNumber('account');
Route::get('/petty-cash/transactions', [PettyCashController::class, 'transactions']);
Route::post('/petty-cash/accounts/{account}/topup', [PettyCashController::class, 'topUp'])->whereNumber('account');
Route::post('/petty-cash/accounts/{account}/disburse', [PettyCashController::class, 'disburse'])->whereNumber('account');
Route::post('/petty-cash/accounts/{account}/reconcile', [PettyCashController::class, 'reconcile'])->whereNumber('account');
Route::get('/petty-cash/reconciliations', [PettyCashController::class, 'reconciliations']);
Route::get('/petty-cash/accounts/{account}/statement', [PettyCashController::class, 'statement'])->whereNumber('account');

Route::get('/accounting/summary', [AccountingController::class, 'summary']);
Route::get('/accounting/ledger', [AccountingController::class, 'ledger']);
Route::get('/accounting/salaries', [AccountingController::class, 'salaries']);
Route::post('/accounting/salaries', [AccountingController::class, 'createSalary']);

// Reports.
Route::get('/performance', [PerformanceController::class, 'index']);
// Governance report runs (frozen, submitted, printable).
Route::get('/reports/catalogue', [ReportRunController::class, 'catalogue']);
Route::get('/reports/recipients', [ReportRunController::class, 'recipients']);
Route::get('/reports/runs', [ReportRunController::class, 'index']);
Route::post('/reports/runs', [ReportRunController::class, 'store']);
Route::get('/reports/runs/inbox', [ReportRunController::class, 'inbox']);
Route::get('/reports/runs/{run}', [ReportRunController::class, 'show'])->whereNumber('run');
Route::post('/reports/runs/{run}/verify', [ReportRunController::class, 'verify'])->whereNumber('run');
Route::post('/reports/runs/{run}/return', [ReportRunController::class, 'return'])->whereNumber('run');
Route::post('/reports/runs/{run}/submit', [ReportRunController::class, 'submit'])->whereNumber('run');
Route::post('/reports/runs/{run}/acknowledge', [ReportRunController::class, 'acknowledge'])->whereNumber('run');
Route::post('/reports/runs/{run}/reject', [ReportRunController::class, 'reject'])->whereNumber('run');
Route::get('/reports/runs/{run}/document', [ReportRunController::class, 'document'])->whereNumber('run');
Route::get('/reports/runs/{run}/export', [ReportRunController::class, 'export'])->whereNumber('run');
Route::get('/reports/consolidated', [ReportRunController::class, 'consolidated']);

Route::get('/reports/end-of-day', [ReportController::class, 'endOfDay']);
Route::get('/reports', [ReportController::class, 'show']);
Route::get('/reports/financial', [FinancialReportController::class, 'summary']);
Route::get('/reports/export/{format}', [ReportController::class, 'export']);
Route::get('/reports/download/{file}', [ReportController::class, 'download'])->where('file', '[A-Za-z0-9_.-]+');

// Notifications.
Route::get('/notifications', [NotificationController::class, 'index']);
Route::get('/notifications/summary', [NotificationController::class, 'summary']);
Route::get('/notifications/unread-count', [NotificationController::class, 'unreadCount']);
Route::post('/notifications/read-all', [NotificationController::class, 'markAllRead']);
Route::post('/notifications/subscribe', [NotificationController::class, 'subscribe']);
Route::post('/notifications/{notification}/read', [NotificationController::class, 'markRead'])->whereNumber('notification');

// Global search.
Route::get('/search', [SearchController::class, 'global']);

// Settings.
Route::get('/settings/preferences', [SettingsController::class, 'preferences']);
Route::get('/settings/mini-mode', [SettingsController::class, 'miniMode']);
Route::put('/settings/mini-mode', [SettingsController::class, 'updateMiniMode']);
Route::get('/settings/receipt', [SettingsController::class, 'receipt']);
Route::put('/settings/receipt', [SettingsController::class, 'updateReceipt']);
Route::get('/settings', [SettingsController::class, 'show']);
Route::put('/settings', [SettingsController::class, 'update']);

// Printers (per-branch hardware registry).
Route::get('/printers', [PrinterController::class, 'index']);
Route::post('/printers', [PrinterController::class, 'store'])->middleware('idempotent');
Route::put('/printers/{printer}', [PrinterController::class, 'update'])->whereNumber('printer');
Route::delete('/printers/{printer}', [PrinterController::class, 'destroy'])->whereNumber('printer');
Route::post('/printers/{printer}/default', [PrinterController::class, 'setDefault'])->whereNumber('printer');
Route::post('/printers/{printer}/ping', [PrinterController::class, 'ping'])->whereNumber('printer');

// Audit & risk.
Route::get('/audit-logs', [AuditController::class, 'index']);
Route::get('/audit-logs/{audit}', [AuditController::class, 'show'])->whereNumber('audit');
Route::get('/risk-flags', [RiskController::class, 'index']);
Route::post('/risk-flags/{flag}/resolve', [RiskController::class, 'resolve'])->whereNumber('flag');
