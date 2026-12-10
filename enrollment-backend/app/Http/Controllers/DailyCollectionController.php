<?php

namespace App\Http\Controllers;

use App\Models\CredentialRequest;
use App\Models\DailyDeposit;
use App\Models\FabricPurchase;
use App\Models\IdCardIssuance;
use App\Models\IdSupplyIssuance;
use App\Models\IncRecord;
use App\Models\OtherCollection;
use App\Models\PaymentCancellation;
use App\Models\TermPayment;
use Illuminate\Support\Facades\DB;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * Everything the cashier took in on one day, in one list.
 *
 * Six different things happen at that one window, and each writes to its own
 * table because each is a different piece of work: a term payment, an INC
 * clearance, a credential request, uniform fabric, a replacement ID, ID
 * supplies. They are all receipts out of the same book, all counted in the
 * same deposit, and a report missing any of them does not reconcile. Adding a
 * seventh means one more row-builder below and nothing else.
 *
 * Two things the paper ledger has that the tables do not:
 *
 * 1. A particular — what the money was for. Nobody types it, because it is
 *    implied by where the row came from: a credential receipt knows which
 *    documents it covers, a fabric receipt knows its meterage, and a term
 *    payment knows whether it is the first of its term. Derived per source, so
 *    the screen and both exports can never disagree about the same row.
 *
 * 2. The deposit. See the DailyDeposit migration.
 *
 * Ordering is the other thing the paper has: receipts run in O.R. order, and
 * an online payment breaks the run because its O.R. is a word ("EWB") rather
 * than a number. Those go to the bottom so the numbered sequence reads
 * unbroken, which is what makes a missing receipt obvious at a glance.
 */
class DailyCollectionController extends Controller
{
    /** The day's receipts, O.R. order, with the deposit recorded against it. */
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate(['date' => ['required', 'date']]);
        $date = date('Y-m-d', strtotime($validated['date']));

        $rows = array_merge($this->liveRows($date), $this->cancelledRows($date));
        usort($rows, [$this, 'byReceiptNumber']);

        $deposit = DailyDeposit::where('collection_date', $date)->first();

        // A cancelled receipt keeps its place in the sequence and counts
        // nothing. Every total below is taken over the live rows only.
        $live = array_filter($rows, fn ($r) => empty($r['cancelled']));
        $voided = array_filter($rows, fn ($r) => !empty($r['cancelled']));

        // Split by where the money actually is, not by what it was for. A
        // grand total alone is the figure nobody can reconcile: the numbered
        // receipts are in the drawer and have to be counted, and each bank's
        // takings are already deposited and have to be confirmed against that
        // bank — which cannot be done from one lump "online" figure.
        $byChannel = [];
        foreach ($live as $receipt) {
            $byChannel[$this->channel($receipt)][] = $receipt;
        }

        $totals = [];
        foreach (self::CHANNELS as $channel) {
            $rowsOf = $byChannel[$channel] ?? [];
            $totals[$channel . '_total'] = round(array_sum(array_column($rowsOf, 'amount')), 2);
            $totals[$channel . '_count'] = count($rowsOf);
        }

        return response()->json([
            'success' => true,
            'data' => array_merge([
                'date' => $date,
                'count' => count($live),
                'cancelled_count' => count($voided),
                'cancelled_total' => round(array_sum(array_column($voided, 'amount')), 2),
                'grand_total' => round(array_sum(array_column($live, 'amount')), 2),
            ], $totals, [
                'payments' => array_values($rows),
                'deposit' => [
                    'amount_deposited' => $deposit ? (float) $deposit->amount_deposited : null,
                    'deposited_date' => $deposit?->deposited_date?->format('Y-m-d'),
                ],
            ]),
        ]);
    }

    /**
     * Record what was banked for a day.
     *
     * One row per day, replaced rather than appended: this is the deposit slip
     * for that date, not a log of attempts to describe it.
     */
    public function storeDeposit(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['required', 'date'],
            'amount_deposited' => ['nullable', 'numeric', 'min:0', 'max:9999999999'],
            'deposited_date' => ['nullable', 'date'],
        ]);

        $deposit = DailyDeposit::updateOrCreate(
            ['collection_date' => date('Y-m-d', strtotime($validated['date']))],
            [
                'amount_deposited' => round((float) ($validated['amount_deposited'] ?? 0), 2),
                'deposited_date' => $validated['deposited_date'] ?? null,
                'recorded_by' => Auth::id(),
            ]
        );

        return response()->json([
            'success' => true,
            'message' => 'Deposit recorded.',
            'data' => [
                'amount_deposited' => (float) $deposit->amount_deposited,
                'deposited_date' => $deposit->deposited_date?->format('Y-m-d'),
            ],
        ]);
    }

    /**
     * Void a receipt.
     *
     * The receipt is snapshotted from the day's own list — not from anything
     * the browser sent — so the voided line says exactly what the live line
     * said. Then the collection itself is reverted, which is what makes the
     * money stop counting everywhere rather than only on this report. Both
     * happen in one transaction: a receipt can never be half-voided.
     */
    public function cancel(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['required', 'date'],
            'reference' => ['required', 'string', 'max:60'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ]);

        $date = date('Y-m-d', strtotime($validated['date']));
        $reference = $validated['reference'];

        $row = collect($this->liveRows($date))->firstWhere('id', $reference);

        if (!$row) {
            return response()->json([
                'success' => false,
                'message' => 'That receipt is no longer on this day — it may already have been cancelled.',
            ], 404);
        }

        [$source, $id] = array_pad(explode('-', $reference, 2), 2, null);

        try {
            DB::transaction(function () use ($row, $source, $id, $reference, $date, $validated) {
                PaymentCancellation::create([
                    'source' => $source,
                    'reference' => $reference,
                    'collection_date' => $date,
                    'or_number' => $row['or_number'],
                    'student_name' => $row['name'],
                    'student_id_number' => $row['student_id_number'] ?? null,
                    'course_code' => $row['course_code'] ?? null,
                    'particulars' => $row['particulars'],
                    'amount' => $row['amount'],
                    'reason' => trim($validated['reason']),
                    'cancelled_by' => Auth::id(),
                ]);

                $this->revert($source, (int) $id, $date, $row);
            });
        } catch (\Illuminate\Database\UniqueConstraintViolationException $e) {
            return response()->json([
                'success' => false,
                'message' => 'That receipt has already been cancelled.',
            ], 409);
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'message' => 'Could not cancel that receipt. Nothing was changed.',
                'error' => $e->getMessage(),
            ], 500);
        }

        return response()->json([
            'success' => true,
            'message' => 'O.R. ' . ($row['or_number'] ?: '—') . ' cancelled. It stays on the day\'s list, counting nothing.',
        ]);
    }

    /**
     * Correct the O.R. number or the amount on a receipt already written.
     *
     * Both are typed by hand at the window and a wrong one is usually found at
     * the end of the day, against the drawer. Without this the only remedy is
     * to void the receipt and write it again, which burns an O.R. and leaves a
     * cancelled line on a day where nothing was actually cancelled.
     *
     * One O.R. can cover several charges — six INC subjects, or a COR and four
     * photocopies. The number belongs to the receipt, so it moves on every
     * charge under it. The amounts belong to the charges one at a time, so
     * they are corrected one at a time, by id: a corrected total handed back
     * as one figure would have to be divided across the charges, and the
     * system guessing at money is the one thing it must never do.
     *
     * Everything is corrected independently: send whichever was typed wrong
     * and the rest is left exactly as it stands, never rewritten with a value
     * the browser happened to be holding.
     */
    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['required', 'date'],
            'reference' => ['required', 'string', 'max:60'],
            // Both are optional and neither defaults: a field that is absent is
            // one nobody touched. Present-but-blank is still meaningful for the
            // O.R., since that is how an online payment is filed.
            'or_number' => ['sometimes', 'nullable', 'string', 'max:50'],
            // A receipt worth nothing is a cancellation, which has its own door.
            'amount' => ['sometimes', 'numeric', 'min:0.01', 'max:9999999999'],
            // The same correction for a receipt made of more than one charge,
            // each named by its own id so nothing has to be divided up.
            'amounts' => ['sometimes', 'array', 'min:1', 'max:100'],
            'amounts.*.id' => ['required', 'integer'],
            'amounts.*.amount' => ['required', 'numeric', 'min:0.01', 'max:9999999999'],
        ]);

        $setsOr = $request->has('or_number');
        $setsAmount = $request->has('amount');
        $setsAmounts = $request->has('amounts');

        if (!$setsOr && !$setsAmount && !$setsAmounts) {
            return response()->json([
                'success' => false,
                'message' => 'Nothing to correct — neither the O.R. number nor an amount was changed.',
            ], 422);
        }

        $date = date('Y-m-d', strtotime($validated['date']));
        $reference = $validated['reference'];
        [$source, $id] = array_pad(explode('-', $reference, 2), 2, null);

        $rows = collect($this->liveRows($date));
        $row = $rows->firstWhere('id', $reference);

        if (!$row) {
            // A reference the browser has been holding still names one of the
            // receipt's charges even if it is no longer the one the list leads
            // with, so resolve it that way rather than telling the cashier a
            // receipt they are looking at is gone.
            $row = $rows->first(fn ($r) => str_starts_with((string) $r['id'], $source . '-')
                && collect($r['items'] ?? [])->contains('id', (int) $id));
        }

        if (!$row) {
            return response()->json([
                'success' => false,
                'message' => 'That receipt is no longer on this day — it may have been cancelled.',
            ], 404);
        }

        [$records, $amountColumn] = $this->receiptRecords($source, (int) $id, $date);

        if ($records->isEmpty()) {
            return response()->json([
                'success' => false,
                'message' => 'That receipt could not be found to correct.',
            ], 404);
        }

        $orNumber = trim((string) ($validated['or_number'] ?? ''));
        $orNumber = $orNumber === '' ? null : $orNumber;

        // A corrected amount per charge, by id. A receipt of one charge may
        // send a bare `amount` instead; it means the same thing to that one.
        $byCharge = collect($setsAmounts ? $validated['amounts'] : [])
            ->mapWithKeys(fn ($entry) => [(int) $entry['id'] => round((float) $entry['amount'], 2)]);

        if ($setsAmount) {
            if ($records->count() > 1) {
                return response()->json([
                    'success' => false,
                    'message' => 'O.R. ' . ($row['or_number'] ?: '—') . ' covers ' . $records->count()
                        . ' charges, so an amount has to say which one it belongs to.',
                ], 422);
            }

            $byCharge = collect([$records->first()->getKey() => round((float) $validated['amount'], 2)]);
        }

        $strays = $byCharge->keys()->diff($records->map->getKey());

        if ($strays->isNotEmpty()) {
            return response()->json([
                'success' => false,
                'message' => 'Those charges are not on this receipt — reopen the day and try again.',
            ], 422);
        }

        try {
            DB::transaction(function () use ($records, $amountColumn, $setsOr, $orNumber, $byCharge) {
                foreach ($records as $record) {
                    if ($setsOr) {
                        $record->or_number = $orNumber;
                    }

                    if ($byCharge->has($record->getKey())) {
                        $record->{$amountColumn} = $byCharge[$record->getKey()];
                    }

                    // Saved one model at a time rather than in one statement so
                    // the correction is seen — a hand-edited amount is exactly
                    // the kind of thing the activity history exists for.
                    $record->save();
                }
            });
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'message' => 'Could not correct that receipt. Nothing was changed.',
                'error' => $e->getMessage(),
            ], 500);
        }

        $what = array_filter([
            $setsOr ? 'O.R. ' . ($orNumber ?: '—') : null,
            $byCharge->isNotEmpty() ? 'amount ' . number_format($byCharge->sum(), 2) : null,
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Receipt updated — ' . implode(', ', $what) . '.',
        ]);
    }

    /**
     * Every record a receipt is made of, and the column its money sits in.
     *
     * A receipt is one row in most of these tables and several in two of them,
     * so this is the one place that knows the difference — a correction works
     * on the receipt, not on whichever row happened to be named by the list.
     *
     * @return array{0: \Illuminate\Support\Collection, 1: string}
     */
    private function receiptRecords(string $source, int $id, string $date): array
    {
        // A receipt filed without an O.R. — an online payment — has to be
        // matched on null rather than compared to it, or it matches nothing.
        $sameOr = fn ($query, $value) => $value === null || $value === ''
            ? $query->whereNull('or_number')
            : $query->where('or_number', $value);

        switch ($source) {
            case 'tp':
                return [TermPayment::whereKey($id)->get(), 'amount'];

            case 'cred':
                return [CredentialRequest::whereKey($id)->get(), 'amount'];

            case 'fabric':
                return [FabricPurchase::whereKey($id)->get(), 'amount'];

            case 'idcard':
                return [IdCardIssuance::whereKey($id)->get(), 'fee'];

            case 'idsupply':
                return [IdSupplyIssuance::whereKey($id)->get(), 'amount'];

            case 'inc':
                $first = IncRecord::find($id);

                return [$first
                    ? $sameOr(
                        $this->incReceiptQuery()
                            ->where('pre_enrolled_student_id', $first->pre_enrolled_student_id)
                            ->whereDate('payment_date', $date),
                        $first->or_number
                    )->orderBy('id')->get()
                    : collect(), 'amount'];

            case 'other':
                $first = OtherCollection::find($id);

                return [$first
                    ? $sameOr(
                        OtherCollection::where('student_name', $first->student_name)
                            ->whereDate('collection_date', $date),
                        $first->or_number
                    )->orderBy('id')->get()
                    : collect(), 'amount'];

            default:
                return [collect(), 'amount'];
        }
    }

    /** Every receipt actually written that day, before any cancellations. */
    private function liveRows(string $date): array
    {
        return array_merge(
            $this->termPaymentRows($date),
            $this->incRows($date),
            $this->credentialRows($date),
            $this->fabricRows($date),
            $this->idCardRows($date),
            $this->idSupplyRows($date),
            $this->otherCollectionRows($date),
        );
    }

    /**
     * Put the collection back the way it was before the money was taken.
     *
     * Each kind is reverted in whatever way makes it stop counting in its own
     * part of the system. An INC goes back to awaiting payment, so the student
     * can pay again. A receipt that exists only as a receipt is removed, since
     * the cancellation row above already preserves every detail of it — this
     * is a move out of the live money tables, not a loss of the record.
     *
     * One O.R. can cover several rows (a receipt for six INC subjects, a COR
     * and four photocopies), so each handler reverts the whole receipt rather
     * than the one row the reference names.
     */
    private function revert(string $source, int $id, string $date, array $row): void
    {
        $or = $row['or_number'];

        switch ($source) {
            case 'inc':
                $first = IncRecord::find($id);
                if (!$first) {
                    return;
                }
                $this->incReceiptQuery()
                    ->where('pre_enrolled_student_id', $first->pre_enrolled_student_id)
                    ->where('or_number', $first->or_number)
                    ->whereDate('payment_date', $date)
                    ->get()
                    ->each(function (IncRecord $record) {
                        $record->fill([
                            'amount' => null,
                            'or_number' => null,
                            'payment_date' => null,
                            'cashier_approved_at' => null,
                            'cashier_approved_by' => null,
                        ]);
                        // Back to awaiting_payment, so the student can pay again
                        $record->refreshStatus();
                        $record->save();
                    });
                return;

            case 'other':
                $first = OtherCollection::find($id);
                if (!$first) {
                    return;
                }
                OtherCollection::where('student_name', $first->student_name)
                    ->where('or_number', $first->or_number)
                    ->whereDate('collection_date', $date)
                    ->delete();
                return;

            case 'tp':
                // Removing the installment is what returns the student's
                // balance: nothing that computes a balance has to know.
                TermPayment::whereKey($id)->delete();
                return;

            case 'cred':
                CredentialRequest::whereKey($id)->update([
                    'amount' => null,
                    'or_number' => null,
                    'payment_date' => null,
                    'cashier_approved_at' => null,
                    'cashier_approved_by' => null,
                ]);
                return;

            case 'fabric':
                FabricPurchase::whereKey($id)->delete();
                return;

            case 'idcard':
                IdCardIssuance::whereKey($id)->update(['fee' => null, 'or_number' => null]);
                return;

            case 'idsupply':
                IdSupplyIssuance::whereKey($id)->update(['amount' => null, 'or_number' => null]);
                return;

            default:
                throw new \RuntimeException("Cannot cancel a receipt of kind \"{$source}\" ({$or}).");
        }
    }

    /** The day's voided receipts, still in the sequence, counting nothing. */
    private function cancelledRows(string $date): array
    {
        return PaymentCancellation::onDate($date)
            ->with('canceller:id,name')
            ->get()
            ->map(fn (PaymentCancellation $c) => [
                'id' => 'void-' . $c->id,
                'name' => $c->student_name,
                'student_id_number' => $c->student_id_number,
                'course_code' => $c->course_code ?: 'N/A',
                'particulars' => $c->particulars,
                'or_number' => $c->or_number,
                'amount' => (float) $c->amount,
                // A voided receipt is a record of what was, not something to
                // correct — it has no charges left to name.
                'charges' => 1,
                'items' => [],
                'kind' => $c->source,
                'cancelled' => true,
                'cancel_reason' => $c->reason,
                'cancelled_by' => $c->canceller->name ?? null,
                'cancelled_at' => $c->created_at?->toDateTimeString(),
            ])->all();
    }

    /** Term payments taken that day, each labelled with what it was for. */
    private function termPaymentRows(string $date): array
    {
        $paid = TermPayment::with(['preEnrolledStudent.course'])
            ->whereDate('payment_date', $date)
            ->get();

        if ($paid->isEmpty()) {
            return [];
        }

        $firstOfTerm = $this->firstPaymentPerTerm($paid->pluck('pre_enrolled_student_id')->unique()->all());

        return $paid->map(function (TermPayment $tp) use ($firstOfTerm) {
            $student = $tp->preEnrolledStudent;
            $isRegistration = ($firstOfTerm[$this->termKey($tp)] ?? null) === $tp->id;
            $particulars = $this->termParticular($isRegistration, $tp->semester, $tp->school_year);

            return [
                'id' => 'tp-' . $tp->id,
                'name' => $student ? $student->getFullNameAttribute() : 'Unknown Student',
                'student_id_number' => $student->student_id_number ?? null,
                'course_code' => ($student && $student->course) ? $student->course->course_code : 'N/A',
                'particulars' => $particulars,
                'or_number' => $tp->or_number,
                'amount' => (float) $tp->amount,
                // How many charges this one receipt is made of, and what they
                // are. Only INC and counter charges ever collapse, but every
                // row carries both so nothing reading this has to know which.
                'charges' => 1,
                'items' => [['id' => $tp->id, 'label' => $particulars, 'amount' => (float) $tp->amount]],
                'kind' => $isRegistration ? 'registration' : 'tuition',
            ];
        })->all();
    }

    /**
     * INC receipts taken that day.
     *
     * One receipt routinely covers several subjects — the cashier takes a
     * single O.R. for the lot — so the rows are collapsed back to the receipt
     * the student was handed: "6 INC Subject", one amount, one O.R.
     */
    /**
     * What counts as an INC receipt: paid for, and not since cancelled.
     *
     * One definition, because the list, a correction and a cancellation have
     * to agree on which records a receipt is made of. They did not, and a
     * correction could reach a record the cashier was never shown.
     */
    private function incReceiptQuery()
    {
        return IncRecord::query()
            ->whereNotNull('cashier_approved_at')
            ->where('status', '<>', 'cancelled');
    }

    private function incRows(string $date): array
    {
        $records = $this->incReceiptQuery()
            ->with(['student.course', 'subject:id,subject_code'])
            ->whereDate('payment_date', $date)
            ->orderBy('id')
            ->get();

        $receipts = $records->groupBy(
            fn (IncRecord $r) => $r->pre_enrolled_student_id . '|' . trim((string) $r->or_number)
        );

        return $receipts->map(function ($group) {
            $first = $group->first();
            $student = $first->student;
            $count = $group->count();

            return [
                // The lowest id in the receipt, never "whichever row the
                // database handed back first". A reference built from row
                // order is a different reference on the next query — which is
                // how a receipt the cashier was looking at came back as "no
                // longer on this day" the moment they tried to correct it.
                'id' => 'inc-' . $group->min('id'),
                'name' => $student ? $student->getFullNameAttribute() : 'Unknown Student',
                'student_id_number' => $student->student_id_number ?? null,
                'course_code' => ($student && $student->course) ? $student->course->course_code : 'N/A',
                // The ledger's own wording, singular at any count.
                'particulars' => $count . ' INC Subject',
                'or_number' => $first->or_number,
                'amount' => round((float) $group->sum('amount'), 2),
                'charges' => $count,
                // The charges the receipt is made of, so a wrong figure can be
                // corrected on the one it was typed on.
                'items' => $group->map(fn (IncRecord $r) => [
                    'id' => $r->id,
                    'label' => $r->subject->subject_code ?? ('INC #' . $r->id),
                    'amount' => (float) $r->amount,
                ])->values()->all(),
                'kind' => 'inc',
            ];
        })->values()->all();
    }

    /**
     * Credential requests paid that day.
     *
     * The request carries its own copy of the student's name and course,
     * because a credential can be asked for by somebody who left years ago and
     * is no longer an enrolment anyone can join to.
     */
    private function credentialRows(string $date): array
    {
        return CredentialRequest::whereDate('payment_date', $date)
            ->where('amount', '>', 0)
            ->get()
            ->map(function (CredentialRequest $r) {
                // The documents themselves, as the request lists them — that is
                // what the fee was for, and what the student will ask about.
                $particulars = $this->credentialLabels($r) ?: ('Credential request ' . $r->request_number);

                return [
                    'id' => 'cred-' . $r->id,
                    'name' => $r->student_name,
                    'student_id_number' => $r->student_id_number,
                    'course_code' => $r->course ?: 'N/A',
                    'particulars' => $particulars,
                    'or_number' => $r->or_number,
                    'amount' => (float) $r->amount,
                    'charges' => 1,
                    'items' => [['id' => $r->id, 'label' => $particulars, 'amount' => (float) $r->amount]],
                    'kind' => 'credential',
                ];
            })->all();
    }

    /** "Official Transcript of Records (3p), Certificate of Good Moral (1p)" */
    private function credentialLabels(CredentialRequest $r): string
    {
        $list = $r->credentials;
        if (is_string($list)) {
            $list = json_decode($list, true);
        }
        if (!is_array($list)) {
            return '';
        }

        return implode(', ', array_filter(array_map(static function ($c) {
            $label = is_array($c) ? ($c['label'] ?? $c['type'] ?? null) : null;
            if (!$label) {
                return null;
            }
            $pages = is_array($c) ? ($c['pages'] ?? null) : null;

            return $pages ? "{$label} ({$pages}p)" : $label;
        }, $list)));
    }

    /** Uniform fabric sold that day, with what was cut. */
    private function fabricRows(string $date): array
    {
        return FabricPurchase::with('items.fabricType')
            ->whereDate('purchase_date', $date)
            ->where('amount', '>', 0)
            ->get()
            ->map(function (FabricPurchase $p) {
                $cuts = $p->items
                    ->map(fn ($i) => trim(($i->fabricType->name ?? 'Fabric') . ' ' . rtrim(rtrim((string) $i->meters, '0'), '.') . 'm'))
                    ->implode(', ');

                $particulars = 'Uniform fabric' . ($cuts !== '' ? ' — ' . $cuts : '');

                return [
                    'id' => 'fabric-' . $p->id,
                    'name' => $p->student_name,
                    'student_id_number' => $p->student_id_number,
                    'course_code' => $p->course ?: 'N/A',
                    'particulars' => $particulars,
                    'or_number' => $p->or_number,
                    'amount' => (float) $p->amount,
                    'charges' => 1,
                    'items' => [['id' => $p->id, 'label' => $particulars, 'amount' => (float) $p->amount]],
                    'kind' => 'fabric',
                ];
            })->all();
    }

    /**
     * Replacement ID cards paid for that day.
     *
     * This table has no payment date of its own, and does not need one: the
     * fee and the O.R. are written in the same statement that creates the row,
     * both where a card is reported lost and where a replacement is issued
     * outright, so the row's own creation is the moment the money was taken.
     * If a fee ever becomes editable after the fact, this needs a real
     * payment_date column.
     */
    private function idCardRows(string $date): array
    {
        return IdCardIssuance::with('student.course')
            ->whereDate('created_at', $date)
            ->where('fee', '>', 0)
            ->get()
            ->map(function (IdCardIssuance $c) {
                $student = $c->student;
                $particulars = 'ID card' . ($c->reason ? ' (' . $c->reason . ')' : '');

                return [
                    'id' => 'idcard-' . $c->id,
                    'name' => $student ? $student->getFullNameAttribute() : 'Unknown Student',
                    'student_id_number' => $student->student_id_number ?? null,
                    'course_code' => ($student && $student->course) ? $student->course->course_code : 'N/A',
                    'particulars' => $particulars,
                    'or_number' => $c->or_number,
                    'amount' => (float) $c->fee,
                    'charges' => 1,
                    'items' => [['id' => $c->id, 'label' => $particulars, 'amount' => (float) $c->fee]],
                    'kind' => 'id_card',
                ];
            })->all();
    }

    /**
     * Counter charges taken that day — CORs, COEs, photocopies, the rest.
     *
     * Stored one row per charge, so the rows of a receipt are folded back into
     * the receipt the student was handed: one O.R., one amount, its charges
     * read out in order ("COR, Print / Photocopy — Long x4").
     */
    private function otherCollectionRows(string $date): array
    {
        return OtherCollection::whereDate('collection_date', $date)
            ->orderBy('id')
            ->get()
            ->groupBy(fn (OtherCollection $c) => $c->student_name . '|' . trim((string) $c->or_number))
            ->map(function ($group) {
                $first = $group->first();

                return [
                    // The lowest id in the receipt — see incRows.
                    'id' => 'other-' . $group->min('id'),
                    'name' => $first->student_name,
                    'student_id_number' => $first->student_id_number,
                    'course_code' => $first->course ?: 'N/A',
                    'particulars' => $group
                        ->map(fn ($c) => $c->quantity > 1 ? "{$c->particulars} x{$c->quantity}" : $c->particulars)
                        ->implode(', '),
                    'or_number' => $first->or_number,
                    'amount' => round((float) $group->sum('amount'), 2),
                    'charges' => $group->count(),
                    'items' => $group->map(fn (OtherCollection $c) => [
                        'id' => $c->id,
                        'label' => $c->quantity > 1 ? "{$c->particulars} x{$c->quantity}" : $c->particulars,
                        'amount' => (float) $c->amount,
                    ])->values()->all(),
                    'kind' => 'other',
                ];
            })->values()->all();
    }

    /** Lanyards, holders and the rest, issued and paid for that day. */
    private function idSupplyRows(string $date): array
    {
        return IdSupplyIssuance::with(['student.course', 'item'])
            ->whereDate('issued_on', $date)
            ->where('amount', '>', 0)
            ->get()
            ->map(function (IdSupplyIssuance $s) {
                $student = $s->student;
                $name = $s->item->name ?? 'ID supply';
                $particulars = $s->quantity > 1 ? "{$name} x{$s->quantity}" : $name;

                return [
                    'id' => 'idsupply-' . $s->id,
                    'name' => $student ? $student->getFullNameAttribute() : 'Unknown Student',
                    'student_id_number' => $student->student_id_number ?? null,
                    'course_code' => ($student && $student->course) ? $student->course->course_code : 'N/A',
                    'particulars' => $particulars,
                    'or_number' => $s->or_number,
                    'amount' => (float) $s->amount,
                    'charges' => 1,
                    'items' => [['id' => $s->id, 'label' => $particulars, 'amount' => (float) $s->amount]],
                    'kind' => 'id_supply',
                ];
            })->all();
    }

    /**
     * The id of each student's earliest payment in each of their terms.
     *
     * Earliest by date first, then by id: rows for the current term are
     * rewritten whenever the cashier saves the assessment, so id order alone
     * only holds within a single save.
     */
    private function firstPaymentPerTerm(array $studentIds): array
    {
        $first = [];

        TermPayment::whereIn('pre_enrolled_student_id', $studentIds)
            ->orderBy('payment_date')
            ->orderBy('id')
            ->get(['id', 'pre_enrolled_student_id', 'school_year', 'semester', 'payment_date'])
            ->each(function (TermPayment $tp) use (&$first) {
                $key = $this->termKey($tp);
                if (!isset($first[$key])) {
                    $first[$key] = $tp->id;
                }
            });

        return $first;
    }

    private function termKey(TermPayment $tp): string
    {
        return $tp->pre_enrolled_student_id . '|' . $tp->school_year . '|' . $tp->semester;
    }

    /** "Registration fee for 2nd sem 2026-2027" / "Tuition fee 1st sem 2026-2027". */
    private function termParticular(bool $isRegistration, ?string $semester, ?string $schoolYear): string
    {
        // "1st Semester" is how the system stores it; "1st sem" is how the
        // ledger says it, and this report is read next to the ledger.
        $term = trim(
            trim(str_ireplace(['Semester', 'Sem'], 'sem', (string) $semester))
            . ' ' . trim((string) $schoolYear)
        );

        return trim(($isRegistration ? 'Registration fee for' : 'Tuition fee') . ' ' . $term);
    }

    /**
     * Numbered receipts in sequence, lettered ones after them.
     *
     * An online payment is filed under a word rather than an O.R. number, and
     * left in place it splits the numbered run in two. Any letter at all sends
     * a row to the bottom; a blank goes there too, since it has no place in
     * the sequence either.
     */
    private function byReceiptNumber(array $a, array $b): int
    {
        $rank = function (array $row): array {
            $or = trim((string) ($row['or_number'] ?? ''));

            return $this->isOnline($row)
                ? [1, 0, strtoupper($or), strtoupper((string) $row['name'])]
                : [0, (int) preg_replace('/\D/', '', $or), '', strtoupper((string) $row['name'])];
        };

        return $rank($a) <=> $rank($b);
    }

    /**
     * The banks the school is paid through, and the rest.
     *
     * A bank transfer is filed under the bank's name in place of an O.R.
     * number, so the O.R. column is also the record of where the money went.
     * `other` catches a lettered receipt that names neither — older rows, and
     * a bank added at the window before it is added here — so that the parts
     * always add up to the grand total rather than quietly losing a figure.
     */
    public const BANKS = ['ewb', 'aub'];

    public const CHANNELS = ['cash', 'ewb', 'aub', 'other'];

    /**
     * Where this receipt's money is: in the drawer, or at a named bank.
     *
     * Read off the O.R. itself, which is the only place the cashier records
     * it. Matched on the front of the text so "EWB 12345" counts as EWB.
     */
    private function channel(array $row): string
    {
        $or = strtoupper(trim((string) ($row['or_number'] ?? '')));

        foreach (self::BANKS as $bank) {
            if (str_starts_with($or, strtoupper($bank))) {
                return $bank;
            }
        }

        return $this->isOnline($row) ? 'other' : 'cash';
    }

    /**
     * Filed under a word rather than an O.R. number — not a drawer receipt.
     *
     * One test for both the ordering and the split, so the rows below the
     * divider are exactly the rows outside the cash total.
     */
    private function isOnline(array $row): bool
    {
        $or = trim((string) ($row['or_number'] ?? ''));

        return $or === ''
            || preg_match('/[A-Za-z]/', $or) === 1
            || preg_replace('/\D/', '', $or) === '';
    }
}
