<?php

use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    // Unauthenticated endpoints.
    require __DIR__.'/v1_auth.php';

    // Short-lived signed preview links for staff engagement documents (opened in a new tab).
    Route::get('/engagement-documents/{document}/preview', [App\Http\Controllers\StaffEngagementController::class, 'previewDocument'])
        ->middleware('signed')->whereNumber('document')->name('v1.engagement-document.preview');
    Route::get('/engagement-evidences/{evidence}/preview', [App\Http\Controllers\StaffEngagementController::class, 'previewEvidence'])
        ->middleware('signed')->whereNumber('evidence')->name('v1.engagement-evidence.preview');
    Route::get('/staff-documents/{document}/preview', [App\Http\Controllers\StaffDocumentController::class, 'preview'])
        ->middleware('signed')->whereNumber('document')->name('v1.staff-document.preview');

    // Authenticated, tenant-scoped endpoints.
    Route::middleware(['auth:sanctum', 'tenant', 'subscription.active', 'throttle:auth-api'])->group(function () {
        require __DIR__.'/v1_api.php';
    });
});

// Public health (no auth).
Route::get('/v1/health', fn () => response()->json([
    'success' => true,
    'data' => ['status' => 'ok', 'time' => now()->toIso8601String()],
]))->name('api.health');