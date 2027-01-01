<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\StaffDocument;
use App\Models\User;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class StaffDocumentController extends Controller
{
    /** @return \Illuminate\Database\Eloquent\Builder<StaffDocument> */
    private function documentScope(Request $request): \Illuminate\Database\Eloquent\Builder
    {
        $filters = $request->validate([
            'user_id' => ['nullable', 'integer'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'search' => ['nullable', 'string', 'max:120'],
        ]);

        $actor = $request->user();
        $manager = $actor->canAny(['staff.edit', 'hr.view', 'store.manage']);
        $userId = ! empty($filters['user_id']) ? (int) $filters['user_id'] : null;
        if (! $manager) {
            if ($userId !== null && $userId !== (int) $actor->id) {
                abort(403, 'You may only view your own records.');
            }
            $userId = (int) $actor->id;
        }

        return StaffDocument::query()
            ->with('staff')
            ->where('business_id', TenantContext::businessId())
            ->when($userId !== null, fn ($q) => $q->where('staff_id', $userId))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('created_at', '<=', $filters['to']))
            ->when(! empty($filters['search']), fn ($q) => $q->where(function ($inner) use ($filters) {
                $term = '%'.$filters['search'].'%';
                $inner->where('title', 'like', $term)->orWhere('original_name', 'like', $term);
            }));
    }

    public function allDocuments(Request $request)
    {
        abort_unless($request->user()->canAny(['staff.view', 'staff.edit', 'hr.view']), 403);

        return ApiResponse::success(
            $this->documentScope($request)->orderByDesc('id')->get()
                ->map(fn (StaffDocument $d) => $d->present())->all()
        );
    }

    public function summary(Request $request)
    {
        abort_unless($request->user()->canAny(['staff.view', 'staff.edit', 'hr.view']), 403);
        $rows = $this->documentScope($request)->get();

        return ApiResponse::success([
            'total_documents' => $rows->count(),
            'total_staff_with_documents' => $rows->pluck('staff_id')->unique()->count(),
            'total_images' => $rows->filter(fn (StaffDocument $d) => str_starts_with((string) $d->mime, 'image/'))->count(),
            'total_other_documents' => $rows->filter(fn (StaffDocument $d) => ! str_starts_with((string) $d->mime, 'image/'))->count(),
        ]);
    }

    public function preview(Request $request, int $document)
    {
        TenantContext::setBusinessId((int) $request->query('business_id'));
        $record = StaffDocument::query()->findOrFail($document);
        $relative = ltrim(preg_replace('#^/storage/#', '', (string) $record->path) ?? '', '/');
        abort_if($relative === '' || str_contains($relative, '..') || str_contains($relative, '\\'), 404);
        $disk = Storage::disk('public');
        abort_unless($disk->exists($relative), 404);

        return response()->file($disk->path($relative), [
            'Content-Disposition' => 'inline; filename="'.str_replace(['"', "\r", "\n"], '', (string) $record->original_name).'"',
            'Cache-Control' => 'private, max-age=3600',
        ]);
    }

    public function index(Request $request, int $staff)
    {
        $actor = $request->user();
        $manager = $actor->canAny(['staff.edit', 'hr.view', 'store.manage']);
        if (! $manager) {
            abort_unless((int) $staff === (int) $actor->id && $actor->can('staff.view'), 403);
        } else {
            abort_unless($actor->canAny(['staff.view', 'staff.edit', 'hr.view']), 403);
        }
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
            'file' => ['required', 'file', 'max:10240', 'mimes:jpg,jpeg,png,webp,gif,pdf,doc,docx,xls,xlsx,csv'],
        ]);

        $file = $request->file('file');
        $document = StaffDocument::create([
            'business_id' => TenantContext::businessId(),
            'staff_id' => (int) $staff,
            'title' => $data['title'],
            'path' => '/storage/'.$file->store('staff-documents', 'public'),
            'original_name' => $file->getClientOriginalName(),
            'mime' => $file->getMimeType(),
            'size' => $file->getSize(),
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
