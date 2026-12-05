<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Reading the audit trail. There is no writing here on purpose.
 *
 * Entries are raised by the models themselves and by the handful of
 * controllers that own a business event; nothing reaches the table through an
 * HTTP request. That means no endpoint exists that could be used to forge an
 * entry, and combined with the model's append-only guard there is no route
 * through the application that can alter history.
 */
class ActivityLogController extends Controller
{
    /** Kept modest: the page loads more on demand rather than in one gulp. */
    private const PAGE = 40;
    private const MAX_PAGE = 100;

    /**
     * The feed, newest first.
     *
     * Paged on the last id seen rather than an offset, so a reader partway
     * down the list cannot have an entry skipped or repeated underneath them
     * when something new is written — and page 500 costs the same as page 1.
     */
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'cursor' => 'nullable|integer|min:1',
            'limit' => 'nullable|integer|min:1|max:' . self::MAX_PAGE,
            'action' => 'nullable|string|max:60',
            'actor_id' => 'nullable|integer',
            'subject_type' => 'nullable|string|max:40',
            'subject_id' => 'nullable|integer',
            'from' => 'nullable|date',
            'to' => 'nullable|date',
            'q' => 'nullable|string|max:120',
        ]);

        $limit = (int) ($filters['limit'] ?? self::PAGE);

        $rows = ActivityLog::query()
            ->before($filters['cursor'] ?? null)
            ->category($filters['action'] ?? null)
            ->subject($filters['subject_type'] ?? null, $filters['subject_id'] ?? null)
            ->betweenDates($filters['from'] ?? null, $filters['to'] ?? null)
            ->search($filters['q'] ?? null)
            ->when(
                $filters['actor_id'] ?? null,
                fn ($query, $id) => $query->where('actor_id', $id),
            )
            ->orderByDesc('id')
            // One more than asked for: its presence is how the page knows
            // there is another to fetch, without a second counting query.
            ->limit($limit + 1)
            ->get();

        $hasMore = $rows->count() > $limit;
        $page = $rows->take($limit);

        return response()->json([
            'success' => true,
            'data' => $page->map(fn (ActivityLog $row) => $this->present($row))->values(),
            'next_cursor' => $hasMore ? $page->last()->id : null,
        ]);
    }

    /**
     * What the filter controls offer, taken from what is actually in the log
     * rather than from a hardcoded list — so a kind of event added later
     * appears in the filters without anybody remembering to register it.
     */
    public function filters(): JsonResponse
    {
        $actions = ActivityLog::query()
            ->selectRaw('action, COUNT(*) AS total')
            ->groupBy('action')
            ->orderBy('action')
            ->get();

        // Grouped by the part before the dot, which is the level a reader
        // actually thinks in: "show me payments", not "show me payment.voided".
        $groups = $actions
            ->groupBy(fn ($row) => explode('.', $row->action)[0])
            ->map(fn ($rows, $prefix) => [
                'key' => $prefix,
                'label' => ucfirst(str_replace('_', ' ', $prefix)),
                'total' => (int) $rows->sum('total'),
                'actions' => $rows->map(fn ($row) => [
                    'key' => $row->action,
                    'label' => ucfirst(str_replace('_', ' ', explode('.', $row->action)[1] ?? $row->action)),
                    'total' => (int) $row->total,
                ])->values(),
            ])
            ->values();

        $actors = ActivityLog::query()
            ->selectRaw('actor_id, actor_name, actor_role, COUNT(*) AS total')
            ->whereNotNull('actor_id')
            ->groupBy('actor_id', 'actor_name', 'actor_role')
            ->orderByDesc('total')
            ->limit(200)
            ->get()
            ->map(fn ($row) => [
                'id' => (int) $row->actor_id,
                'name' => $row->actor_name,
                'role' => $row->actor_role,
                'total' => (int) $row->total,
            ]);

        return response()->json([
            'success' => true,
            'data' => [
                'groups' => $groups,
                'actors' => $actors,
                'total' => (int) $actions->sum('total'),
                'today' => ActivityLog::where('created_at', '>=', now()->startOfDay())->count(),
            ],
        ]);
    }

    /**
     * Shaped rather than handed over whole: the page is given exactly the
     * fields it draws, so adding a column to the table does not silently
     * start publishing it.
     */
    private function present(ActivityLog $row): array
    {
        return [
            'id' => $row->id,
            'action' => $row->action,
            'category' => explode('.', $row->action)[0],
            'summary' => $row->summary,
            'actor_id' => $row->actor_id,
            'actor_name' => $row->actor_name,
            'actor_role' => $row->actor_role,
            'subject_type' => $row->subject_type,
            'subject_id' => $row->subject_id,
            'subject_label' => $row->subject_label,
            'changes' => $row->changes,
            'ip' => $row->ip,
            'created_at' => $row->created_at?->toIso8601String(),
        ];
    }
}
