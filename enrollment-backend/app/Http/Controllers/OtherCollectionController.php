<?php

namespace App\Http\Controllers;

use App\Models\CollectionFeeType;
use App\Models\OtherCollection;
use App\Models\PreEnrolledStudent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/**
 * The counter's other takings: CORs, COEs, photocopies and the rest.
 *
 * Authorisation is on the routes (see routes/api.php) — Admin and Cashier.
 *
 * Every figure that reaches the database is computed here. The page shows a
 * running total as the cashier types, but that total is a convenience, not the
 * record: quantity × unit price is recalculated on the way in, so a receipt
 * can never be saved saying something its own numbers do not support.
 */
class OtherCollectionController extends Controller
{
    /** One receipt's worth of lines. Keeps a single request bounded. */
    private const MAX_LINES = 50;

    /** Beyond this a report is not a report, and the query hurts. */
    private const MAX_EXPORT = 5000;

    /** The price list behind the particulars dropdown. */
    public function feeTypes(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => CollectionFeeType::offered()->get(['id', 'code', 'label', 'unit_price', 'unit']),
        ]);
    }

    /** Students to attach a receipt to, for the search box. */
    public function searchStudents(Request $request): JsonResponse
    {
        $search = trim((string) $request->input('search', ''));
        if ($search === '') {
            return response()->json(['success' => true, 'data' => []]);
        }

        $students = PreEnrolledStudent::with('course:id,course_code,course_name')
            ->nameSearch($search)
            ->orderBy('last_name')
            ->take(12)
            ->get();

        return response()->json([
            'success' => true,
            'data' => $students->map(fn (PreEnrolledStudent $s) => [
                'id' => $s->id,
                'name' => $s->getFullNameAttribute(),
                'student_id_number' => $s->student_id_number,
                'course' => $s->course->course_code ?? null,
                'year_level' => $s->year,
            ]),
        ]);
    }

    /**
     * The ledger, a page at a time.
     *
     * Never the whole table: this grows by a handful of rows a day forever,
     * and the page only ever shows what is being looked for.
     */
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['nullable', 'date'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'search' => ['nullable', 'string', 'max:120'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $page = OtherCollection::query()
            ->onDate($validated['date'] ?? null)
            ->between($validated['from'] ?? null, $validated['to'] ?? null)
            ->search($validated['search'] ?? null)
            ->with('recorder:id,name')
            ->orderByDesc('collection_date')
            ->orderByDesc('id')
            ->paginate($validated['per_page'] ?? 25);

        return response()->json([
            'success' => true,
            'data' => $page->items(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    /**
     * What the counter has taken — today, this month, and over the filter.
     *
     * Three aggregates in the database rather than a page of rows added up in
     * the browser, which would only ever total the page being looked at.
     */
    public function summary(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['nullable', 'date'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'search' => ['nullable', 'string', 'max:120'],
        ]);

        $today = now()->toDateString();

        $filtered = OtherCollection::query()
            ->onDate($validated['date'] ?? null)
            ->between($validated['from'] ?? null, $validated['to'] ?? null)
            ->search($validated['search'] ?? null);

        $byParticular = (clone $filtered)
            ->select('particulars', DB::raw('SUM(quantity) as qty'), DB::raw('SUM(amount) as total'))
            ->groupBy('particulars')
            ->orderByDesc('total')
            ->get();

        return response()->json([
            'success' => true,
            'data' => [
                'today' => (float) OtherCollection::whereDate('collection_date', $today)->sum('amount'),
                'month' => (float) OtherCollection::whereYear('collection_date', now()->year)
                    ->whereMonth('collection_date', now()->month)
                    ->sum('amount'),
                'filtered' => (float) (clone $filtered)->sum('amount'),
                'filtered_lines' => (clone $filtered)->count(),
                'by_particular' => $byParticular,
            ],
        ]);
    }

    /**
     * Save a receipt.
     *
     * Several lines can share one O.R. number — a COR and four long pages is
     * one receipt and two charges. The whole receipt goes in one transaction,
     * so a bad line cannot leave half a receipt recorded.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'pre_enrolled_student_id' => ['nullable', 'integer', 'exists:pre_enrolled_students,id'],
            'student_name' => ['required', 'string', 'max:255'],
            'student_id_number' => ['nullable', 'string', 'max:100'],
            'course' => ['nullable', 'string', 'max:255'],
            'or_number' => ['required', 'string', 'max:100'],
            'collection_date' => ['required', 'date'],
            'remarks' => ['nullable', 'string', 'max:255'],
            'lines' => ['required', 'array', 'min:1', 'max:' . self::MAX_LINES],
            'lines.*.collection_fee_type_id' => ['nullable', 'integer', 'exists:collection_fee_types,id'],
            'lines.*.particulars' => ['required', 'string', 'max:255'],
            'lines.*.quantity' => ['required', 'integer', 'min:1', 'max:100000'],
            'lines.*.unit_price' => ['required', 'numeric', 'min:0', 'max:9999999999'],
        ], [
            'lines.required' => 'Add at least one charge before saving.',
            'lines.max' => 'That is more than ' . self::MAX_LINES . ' charges on one receipt.',
        ]);

        $now = now();
        $shared = [
            'pre_enrolled_student_id' => $validated['pre_enrolled_student_id'] ?? null,
            'student_name' => trim($validated['student_name']),
            'student_id_number' => $validated['student_id_number'] ?? null,
            'course' => $validated['course'] ?? null,
            'or_number' => trim($validated['or_number']),
            'collection_date' => date('Y-m-d', strtotime($validated['collection_date'])),
            'remarks' => $validated['remarks'] ?? null,
            'recorded_by' => Auth::id(),
            'created_at' => $now,
            'updated_at' => $now,
        ];

        $rows = [];
        foreach ($validated['lines'] as $line) {
            $quantity = (int) $line['quantity'];
            $unitPrice = round((float) $line['unit_price'], 2);

            $rows[] = $shared + [
                'collection_fee_type_id' => $line['collection_fee_type_id'] ?? null,
                'particulars' => trim($line['particulars']),
                'quantity' => $quantity,
                'unit_price' => $unitPrice,
                'amount' => round($quantity * $unitPrice, 2),
            ];
        }

        try {
            DB::transaction(fn () => OtherCollection::insert($rows));
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'message' => 'Could not save that receipt. Nothing was written.',
                'error' => $e->getMessage(),
            ], 500);
        }

        return response()->json([
            'success' => true,
            'message' => count($rows) . ' ' . (count($rows) === 1 ? 'charge' : 'charges')
                . ' recorded under O.R. ' . $shared['or_number'] . '.',
            'saved' => count($rows),
            'total' => round(array_sum(array_column($rows, 'amount')), 2),
        ], 201);
    }

    /** Correct one recorded charge — a wrong count, a mistyped O.R. */
    public function update(Request $request, OtherCollection $otherCollection): JsonResponse
    {
        $validated = $request->validate([
            'student_name' => ['required', 'string', 'max:255'],
            'student_id_number' => ['nullable', 'string', 'max:100'],
            'course' => ['nullable', 'string', 'max:255'],
            'or_number' => ['required', 'string', 'max:100'],
            'collection_date' => ['required', 'date'],
            'collection_fee_type_id' => ['nullable', 'integer', 'exists:collection_fee_types,id'],
            'particulars' => ['required', 'string', 'max:255'],
            'quantity' => ['required', 'integer', 'min:1', 'max:100000'],
            'unit_price' => ['required', 'numeric', 'min:0', 'max:9999999999'],
            'remarks' => ['nullable', 'string', 'max:255'],
        ]);

        $quantity = (int) $validated['quantity'];
        $unitPrice = round((float) $validated['unit_price'], 2);

        $otherCollection->update([
            'student_name' => trim($validated['student_name']),
            'student_id_number' => $validated['student_id_number'] ?? null,
            'course' => $validated['course'] ?? null,
            'or_number' => trim($validated['or_number']),
            'collection_date' => date('Y-m-d', strtotime($validated['collection_date'])),
            'collection_fee_type_id' => $validated['collection_fee_type_id'] ?? null,
            'particulars' => trim($validated['particulars']),
            'quantity' => $quantity,
            'unit_price' => $unitPrice,
            'amount' => round($quantity * $unitPrice, 2),
            'remarks' => $validated['remarks'] ?? null,
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Charge updated.',
            'data' => $otherCollection->fresh(),
        ]);
    }

    /** Remove one charge — a line recorded in error. */
    public function destroy(OtherCollection $otherCollection): JsonResponse
    {
        $otherCollection->delete();

        return response()->json(['success' => true, 'message' => 'Charge removed.']);
    }

    /** Everything matching the filter, for the report. Capped. */
    public function export(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['nullable', 'date'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'search' => ['nullable', 'string', 'max:120'],
        ]);

        $query = OtherCollection::query()
            ->onDate($validated['date'] ?? null)
            ->between($validated['from'] ?? null, $validated['to'] ?? null)
            ->search($validated['search'] ?? null);

        $total = (clone $query)->count();
        if ($total > self::MAX_EXPORT) {
            return response()->json([
                'success' => false,
                'message' => "That is {$total} charges — narrow the dates first.",
            ], 422);
        }

        $rows = $query
            ->orderBy('collection_date')
            ->orderBy('or_number')
            ->orderBy('id')
            ->get([
                'id', 'collection_date', 'or_number', 'student_name', 'student_id_number',
                'course', 'particulars', 'quantity', 'unit_price', 'amount', 'remarks',
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }
}
