<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\StaffAnnouncement;
use App\Models\StaffEngagementDocument;
use App\Models\StaffComment;
use App\Models\StaffQuery;
use App\Models\StaffTask;
use App\Models\StaffTaskEvidence;
use App\Models\User;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class StaffEngagementController extends Controller
{
    private function manage(Request $request): void
    {
        abort_unless($request->user()->canAny(['staff.edit', 'store.manage']), 403);
    }

    /** @return array<string, array<int, string>> */
    private function documentRules(): array
    {
        return [
            'documents' => ['nullable', 'array', 'max:5'],
            'documents.*' => ['file', 'mimes:jpg,jpeg,png,webp,gif,pdf,xls,xlsx,csv', 'max:10240'],
        ];
    }

    private function storeDocuments(Request $request, Model $record): void
    {
        foreach ($request->file('documents', []) as $file) {
            /** @var UploadedFile $file */
            StaffEngagementDocument::create([
                'business_id' => TenantContext::businessId(),
                'attachable_type' => $record->getMorphClass(),
                'attachable_id' => (int) $record->id,
                'path' => '/storage/'.$file->store('staff-engagement', 'public'),
                'original_name' => $file->getClientOriginalName(),
                'mime' => $file->getMimeType(),
                'size' => $file->getSize(),
                'uploaded_by' => $request->user()->id,
            ]);
        }
    }

    /** @return \Illuminate\Database\Eloquent\Builder<StaffAnnouncement> */
    private function announcementScope(Request $request): \Illuminate\Database\Eloquent\Builder
    {
        $user = $request->user();
        $branchIds = TenantContext::hasBranch() ? [TenantContext::branchId()] : ($user->branch_ids ?? []);
        $filters = $request->validate([
            'audience' => ['nullable', 'in:all,branch,department'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
        ]);

        return StaffAnnouncement::query()
            ->with('documents')
            ->where('business_id', TenantContext::businessId())
            ->where(function ($q) use ($user, $branchIds) {
                $q->where('audience', 'all');
                if ($user->department_id !== null) {
                    $q->orWhere('audience', 'department')->where('department_id', $user->department_id);
                }
                foreach ($branchIds as $branchId) {
                    $q->orWhere('audience', 'branch')->where('branch_id', $branchId);
                }
            })
            ->when(! empty($filters['audience']), fn ($q) => $q->where('audience', $filters['audience']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('created_at', '<=', $filters['to']));
    }

    public function announcements(Request $request)
    {
        $perPage = min(max((int) $request->query('per_page', 20), 1), 100);

        return ApiResponse::paginator(
            $this->announcementScope($request)->orderByDesc('id')->paginate($perPage),
            map: fn (StaffAnnouncement $a) => $a->present(),
        );
    }

    public function announcementsSummary(Request $request)
    {
        $rows = $this->announcementScope($request)->get();

        return ApiResponse::success([
            'total_announcements' => $rows->count(),
            'total_all_staff' => $rows->where('audience', 'all')->count(),
            'total_targeted' => $rows->whereIn('audience', ['branch', 'department'])->count(),
            'total_documents' => (int) $rows->sum(fn (StaffAnnouncement $a) => $a->documents->count()),
        ]);
    }

    public function createAnnouncement(Request $request)
    {
        $this->manage($request);
        $data = $request->validate([
            'title' => ['required', 'string', 'max:150'],
            'body' => ['required', 'string', 'max:4000'],
            'audience' => ['required', 'in:all,branch,department'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            ...$this->documentRules(),
        ]);

        $record = StaffAnnouncement::create([
            'business_id' => TenantContext::businessId(),
            'title' => $data['title'],
            'body' => $data['body'],
            'audience' => $data['audience'],
            'branch_id' => $data['audience'] === 'branch' ? $data['branch_id'] : null,
            'department_id' => $data['audience'] === 'department' ? $data['department_id'] : null,
            'created_by' => $request->user()->id,
            'published_at' => now(),
        ]);
        $this->storeDocuments($request, $record);
        AuditLog::record('staff.announcement_posted', 'staff_announcement', (int) $record->id, []);

        return ApiResponse::success($record->present(), 'Announcement posted.');
    }

    public function queries(Request $request)
    {
        $user = $request->user();
        $query = StaffQuery::query()->with('documents')->where('business_id', TenantContext::businessId());
        if (! $user->canAny(['staff.edit', 'store.manage'])) {
            $query->where('staff_id', $user->id);
        }
        $filters = $request->validate([
            'user_id' => ['nullable', 'integer'],
            'status' => ['nullable', 'in:open,resolved'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
        ]);
        $query->when(! empty($filters['user_id']), fn ($q) => $q->where('staff_id', (int) $filters['user_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('created_at', '<=', $filters['to']));

        $perPage = min(max((int) $request->query('per_page', 20), 1), 100);

        return ApiResponse::paginator(
            $query->with('staff')->orderByDesc('id')->paginate($perPage),
            map: fn (StaffQuery $q) => $q->present(),
        );
    }

    public function createQuery(Request $request)
    {
        $this->manage($request);
        $data = $request->validate([
            'staff_id' => ['required', 'integer', 'exists:users,id'],
            'title' => ['required', 'string', 'max:150'],
            'message' => ['required', 'string', 'max:4000'],
            ...$this->documentRules(),
        ]);

        $record = StaffQuery::create([
            'business_id' => TenantContext::businessId(),
            'staff_id' => (int) $data['staff_id'],
            'title' => $data['title'],
            'message' => $data['message'],
            'status' => 'open',
            'created_by' => $request->user()->id,
        ]);
        $this->storeDocuments($request, $record);
        AuditLog::record('staff.query_issued', 'staff_query', (int) $record->id, []);

        return ApiResponse::success($record->present(), 'Query issued.');
    }

    public function respondQuery(Request $request, int $query)
    {
        $this->manage($request);
        $data = $request->validate(['response' => ['required', 'string', 'max:4000']]);
        $record = StaffQuery::query()->findOrFail($query);
        $record->forceFill([
            'status' => 'resolved',
            'response' => $data['response'],
            'responded_by' => $request->user()->id,
            'responded_at' => now(),
        ])->save();

        return ApiResponse::success($record->present(), 'Query resolved.');
    }

    public function tasks(Request $request)
    {
        $user = $request->user();
        $query = StaffTask::query()->where('business_id', TenantContext::businessId());
        if (! $user->canAny(['staff.edit', 'store.manage'])) {
            $query->where('staff_id', $user->id);
        }
        $filters = $request->validate([
            'user_id' => ['nullable', 'integer'],
            'status' => ['nullable', 'in:assigned,submitted,completed,accepted,returned,cancelled'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
        ]);
        $query->when(! empty($filters['user_id']), fn ($q) => $q->where('staff_id', (int) $filters['user_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status'] === 'accepted' ? 'completed' : $filters['status']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('created_at', '<=', $filters['to']));

        $perPage = min(max((int) $request->query('per_page', 20), 1), 100);

        return ApiResponse::paginator(
            $query->with(['staff', 'evidences', 'documents'])->orderByDesc('id')->paginate($perPage),
            map: fn (StaffTask $t) => $t->present(true),
        );
    }

    public function createTask(Request $request)
    {
        $this->manage($request);
        $data = $request->validate([
            'staff_id' => ['required', 'integer', 'exists:users,id'],
            'title' => ['required', 'string', 'max:150'],
            'description' => ['nullable', 'string', 'max:4000'],
            'due_date' => ['nullable', 'date'],
            ...$this->documentRules(),
        ]);

        $record = StaffTask::create([
            'business_id' => TenantContext::businessId(),
            'staff_id' => (int) $data['staff_id'],
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'due_date' => $data['due_date'] ?? null,
            'status' => 'assigned',
            'created_by' => $request->user()->id,
        ]);
        $this->storeDocuments($request, $record);
        AuditLog::record('staff.task_assigned', 'staff_task', (int) $record->id, []);

        return ApiResponse::success($record->present(), 'Task assigned.');
    }

    public function submitTask(Request $request, int $task)
    {
        $record = StaffTask::query()->findOrFail($task);
        abort_unless($record->staff_id === $request->user()->id || $request->user()->can('staff.edit'), 403);
        abort_unless(in_array($record->status, ['assigned', 'returned'], true), 422, 'Only assigned or returned tasks can be submitted.');

        $data = $request->validate([
            'report' => ['required', 'string', 'max:4000'],
            'documents' => ['required', 'array', 'min:1', 'max:5'],
            'documents.*' => ['file', 'mimes:jpg,jpeg,png,webp,gif,pdf,xls,xlsx,csv', 'max:10240'],
            'evidences' => ['nullable', 'array', 'max:5'],
            'evidences.*' => ['file', 'image', 'max:4096'],
        ]);

        return ApiResponse::success(DB::transaction(function () use ($record, $data, $request) {
            $files = $request->file('evidences') ?? [];
            if ($record->evidences()->count() + count($files) > 5) {
                abort(422, 'A task can have at most 5 evidence images.');
            }
            foreach ($files as $file) {
                /** @var UploadedFile $file */
                StaffTaskEvidence::create([
                    'business_id' => TenantContext::businessId(),
                    'staff_task_id' => (int) $record->id,
                    'path' => '/storage/'.$file->store('task-evidence', 'public'),
                    'original_name' => $file->getClientOriginalName(),
                ]);
            }
            $this->storeDocuments($request, $record);
            $record->forceFill([
                'status' => 'submitted',
                'report' => $data['report'],
                'submitted_at' => now(),
            ])->save();

            return $record->load(['evidences', 'documents'])->present(true);
        }), 'Task submitted for review.');
    }

    public function reviewTask(Request $request, int $task)
    {
        // Only the business admin (or staff explicitly delegated staff.edit) can complete/return/cancel a task.
        abort_unless($request->user()->can('staff.edit'), 403);
        $data = $request->validate([
            'decision' => ['required', 'in:completed,accepted,returned,cancelled,canceled'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);
        $record = StaffTask::query()->with('documents')->findOrFail($task);
        $decision = in_array($data['decision'], ['cancelled', 'canceled'], true) ? 'cancelled' : $data['decision'];

        if (in_array($decision, ['completed', 'accepted', 'returned'], true)) {
            abort_unless($record->status === 'submitted', 422, 'The assigned staff must submit a report and evidence documents first.');
        }
        if (in_array($decision, ['completed', 'accepted'], true) && $record->documents()->count() === 0) {
            abort(422, 'Evidence documents are required before marking a task completed.');
        }
        if ($decision === 'cancelled' && in_array($record->status, ['completed', 'cancelled'], true)) {
            abort(422, 'This task can no longer be cancelled.');
        }

        $status = $decision === 'returned' ? 'returned' : ($decision === 'cancelled' ? 'cancelled' : 'completed');
        $record->forceFill([
            'status' => $status,
            'review_notes' => $data['notes'] ?? null,
            'reviewed_by' => $request->user()->id,
            'reviewed_at' => now(),
        ])->save();
        AuditLog::record('staff.task_reviewed', 'staff_task', (int) $record->id, ['decision' => $status]);

        $message = $status === 'completed' ? 'Task completed.' : ($status === 'cancelled' ? 'Task cancelled.' : 'Task returned for revision.');

        return ApiResponse::success($record->present(true), $message);
    }

    public function comments(Request $request)
    {
        $user = $request->user();
        $query = StaffComment::query()->with('documents')->where('business_id', TenantContext::businessId());
        if (! $user->canAny(['staff.edit', 'store.manage'])) {
            $query->where('staff_id', $user->id);
        }
        $filters = $request->validate([
            'user_id' => ['nullable', 'integer'],
            'status' => ['nullable', 'in:open,acknowledged'],
            'type' => ['nullable', 'in:comment,complaint,suggestion'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
        ]);
        $query->when(! empty($filters['user_id']), fn ($q) => $q->where('staff_id', (int) $filters['user_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['type']), fn ($q) => $q->where('type', $filters['type']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('created_at', '<=', $filters['to']));

        $perPage = min(max((int) $request->query('per_page', 20), 1), 100);

        return ApiResponse::paginator(
            $query->with('staff')->orderByDesc('id')->paginate($perPage),
            map: fn (StaffComment $c) => $c->present(),
        );
    }

    public function createComment(Request $request)
    {
        $data = $request->validate([
            'type' => ['required', 'in:comment,complaint,suggestion'],
            'title' => ['nullable', 'string', 'max:150'],
            'body' => ['required', 'string', 'max:4000'],
            ...$this->documentRules(),
        ]);

        $record = StaffComment::create([
            'business_id' => TenantContext::businessId(),
            'staff_id' => $request->user()->id,
            'type' => $data['type'],
            'title' => $data['title'] ?? null,
            'body' => $data['body'],
            'status' => 'open',
        ]);
        $this->storeDocuments($request, $record);

        return ApiResponse::success($record->present(), 'Comment submitted.');
    }

    public function respondComment(Request $request, int $comment)
    {
        $this->manage($request);
        $data = $request->validate(['response' => ['required', 'string', 'max:4000']]);
        $record = StaffComment::query()->findOrFail($comment);
        $record->forceFill([
            'status' => 'acknowledged',
            'response' => $data['response'],
            'responded_by' => $request->user()->id,
            'responded_at' => now(),
            'read_at' => $record->read_at ?? now(),
            'read_by' => $record->read_by ?? $request->user()->id,
        ])->save();

        return ApiResponse::success($record->present(), 'Response recorded.');
    }

    public function markCommentRead(Request $request, int $comment)
    {
        $this->manage($request);
        $record = StaffComment::query()->findOrFail($comment);
        if (! $record->read_at) {
            $record->forceFill(['read_at' => now(), 'read_by' => $request->user()->id])->save();
        }

        return ApiResponse::success($record->present(), 'Comment marked as read.');
    }

    /** Stream an engagement document via a short-lived signed URL (works in a new browser tab). */
    public function previewDocument(Request $request, int $document)
    {
        TenantContext::setBusinessId((int) $request->query('business_id'));
        $record = StaffEngagementDocument::query()->findOrFail($document);

        return $this->serveStoredFile($record->path, $record->original_name, $record->mime);
    }

    /** Stream a legacy task evidence image via a short-lived signed URL. */
    public function previewEvidence(Request $request, int $evidence)
    {
        TenantContext::setBusinessId((int) $request->query('business_id'));
        $record = StaffTaskEvidence::query()->findOrFail($evidence);

        return $this->serveStoredFile($record->path, $record->original_name ?? 'evidence', null);
    }

    private function serveStoredFile(string $path, string $name, ?string $mime)
    {
        $relative = ltrim(preg_replace('#^/storage/#', '', $path) ?? '', '/');
        abort_if($relative === '' || str_contains($relative, '..') || str_contains($relative, '\\'), 404);
        $disk = Storage::disk('public');
        abort_unless($disk->exists($relative), 404);
        $full = $disk->path($relative);
        $headers = [
            'Content-Disposition' => 'inline; filename="'.str_replace(['"', "\r", "\n"], '', $name).'"',
            'Cache-Control' => 'private, max-age=3600',
        ];
        if ($mime !== null && $mime !== '') {
            $headers['Content-Type'] = $mime;
        }

        return response()->file($full, $headers);
    }
}
