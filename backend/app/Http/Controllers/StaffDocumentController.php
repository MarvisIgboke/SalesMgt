<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\StaffDocument;
use App\Models\User;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;

class StaffDocumentController extends Controller
{
    public function index(Request $request, int $staff)
    {
        abort_unless($request->user()->canAny(['staff.view', 'staff.edit', 'hr.view']), 403);
        User::query()->findOrFail($staff);

        return ApiResponse::success(
            StaffDocument::query()
                ->where('business_id', TenantContext::businessId())
                ->where('staff_id', $staff)
                ->orderByDesc('id')
                ->get()
                ->map(fn (StaffDocument $document) => $document->present())
                ->all()
        );
    }

    public function store(Request $request, int $staff)
    {
        abort_unless($request->user()->canAny(['staff.edit', 'hr.manage']), 403);
        User::query()->findOrFail($staff);

        $data = $request->validate([
            'title' => ['required', 'string', 'max:120'],
            'file' => ['required', 'file', 'max:5120', 'mimes:jpg,jpeg,png,pdf,doc,docx,webp'],
        ]);

        $file = $request->file('file');
        $document = StaffDocument::create([
            'business_id' => TenantContext::businessId(),
            'staff_id' => (int) $staff,
            'title' => $data['title'],
            'path' => '/storage/'.$file->store('staff-documents', 'public'),
            'original_name' => $file->getClientOriginalName(),
            'mime' => $file->getMimeType(),
            'uploaded_by' => $request->user()->id,
        ]);

        AuditLog::record('staff.document_uploaded', 'staff_document', (int) $document->id, [
            'staff_id' => (int) $staff,
            'title' => $document->title,
        ]);

        return ApiResponse::success($document->present(), 'Document uploaded.');
    }

    public function destroy(Request $request, int $document)
    {
        abort_unless($request->user()->canAny(['staff.edit', 'hr.manage']), 403);
        $model = StaffDocument::query()->findOrFail($document);
        $model->delete();
        AuditLog::record('staff.document_removed', 'staff_document', $document, []);

        return ApiResponse::success(null, 'Document removed.');
    }
}
