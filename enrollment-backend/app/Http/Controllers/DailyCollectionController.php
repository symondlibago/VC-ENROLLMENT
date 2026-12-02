<?php

namespace App\Http\Controllers;

use App\Models\CredentialRequest;
use App\Models\DailyDeposit;
use App\Models\FabricPurchase;
use App\Models\IdCardIssuance;
use App\Models\IdSupplyIssuance;
use App\Models\IncRecord;
use App\Models\OtherCollection;
use App\Models\TermPayment;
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

        $rows = array_merge(
            $this->termPaymentRows($date),
            $this->incRows($date),
            $this->credentialRows($date),
            $this->fabricRows($date),
            $this->idCardRows($date),
            $this->idSupplyRows($date),
            $this->otherCollectionRows($date),
        );
        usort($rows, [$this, 'byReceiptNumber']);

        $deposit = DailyDeposit::where('collection_date', $date)->first();

        // Split by how the money arrived, not by what it was for. A grand
        // total alone is the figure nobody can reconcile: only the numbered
        // receipts are in the drawer, and the lettered ones are already in the
        // bank, so one number has to be counted and the other confirmed.
        $online = array_filter($rows, fn ($r) => $this->isOnline($r));
        $cash = array_filter($rows, fn ($r) => !$this->isOnline($r));

        return response()->json([
            'success' => true,
            'data' => [
                'date' => $date,
                'count' => count($rows),
                'grand_total' => round(array_sum(array_column($rows, 'amount')), 2),
                'cash_total' => round(array_sum(array_column($cash, 'amount')), 2),
                'cash_count' => count($cash),
                'online_total' => round(array_sum(array_column($online, 'amount')), 2),
                'online_count' => count($online),
                'payments' => array_values($rows),
                'deposit' => [
                    'amount_deposited' => $deposit ? (float) $deposit->amount_deposited : null,
                    'deposited_date' => $deposit?->deposited_date?->format('Y-m-d'),
                ],
            ],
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

            return [
                'id' => 'tp-' . $tp->id,
                'name' => $student ? $student->getFullNameAttribute() : 'Unknown Student',
                'student_id_number' => $student->student_id_number ?? null,
                'course_code' => ($student && $student->course) ? $student->course->course_code : 'N/A',
                'particulars' => $this->termParticular($isRegistration, $tp->semester, $tp->school_year),
                'or_number' => $tp->or_number,
                'amount' => (float) $tp->amount,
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
    private function incRows(string $date): array
    {
        $records = IncRecord::with(['student.course'])
            ->whereDate('payment_date', $date)
            ->whereNotNull('cashier_approved_at')
            ->where('status', '<>', 'cancelled')
            ->get();

        $receipts = $records->groupBy(
            fn (IncRecord $r) => $r->pre_enrolled_student_id . '|' . trim((string) $r->or_number)
        );

        return $receipts->map(function ($group) {
            $first = $group->first();
            $student = $first->student;
            $count = $group->count();

            return [
                'id' => 'inc-' . $first->id,
                'name' => $student ? $student->getFullNameAttribute() : 'Unknown Student',
                'student_id_number' => $student->student_id_number ?? null,
                'course_code' => ($student && $student->course) ? $student->course->course_code : 'N/A',
                // The ledger's own wording, singular at any count.
                'particulars' => $count . ' INC Subject',
                'or_number' => $first->or_number,
                'amount' => round((float) $group->sum('amount'), 2),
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
            ->map(fn (CredentialRequest $r) => [
                'id' => 'cred-' . $r->id,
                'name' => $r->student_name,
                'student_id_number' => $r->student_id_number,
                'course_code' => $r->course ?: 'N/A',
                // The documents themselves, as the request lists them — that is
                // what the fee was for, and what the student will ask about.
                'particulars' => $this->credentialLabels($r) ?: ('Credential request ' . $r->request_number),
                'or_number' => $r->or_number,
                'amount' => (float) $r->amount,
                'kind' => 'credential',
            ])->all();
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

                return [
                    'id' => 'fabric-' . $p->id,
                    'name' => $p->student_name,
                    'student_id_number' => $p->student_id_number,
                    'course_code' => $p->course ?: 'N/A',
                    'particulars' => 'Uniform fabric' . ($cuts !== '' ? ' — ' . $cuts : ''),
                    'or_number' => $p->or_number,
                    'amount' => (float) $p->amount,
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

                return [
                    'id' => 'idcard-' . $c->id,
                    'name' => $student ? $student->getFullNameAttribute() : 'Unknown Student',
                    'student_id_number' => $student->student_id_number ?? null,
                    'course_code' => ($student && $student->course) ? $student->course->course_code : 'N/A',
                    'particulars' => 'ID card' . ($c->reason ? ' (' . $c->reason . ')' : ''),
                    'or_number' => $c->or_number,
                    'amount' => (float) $c->fee,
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
                    'id' => 'other-' . $first->id,
                    'name' => $first->student_name,
                    'student_id_number' => $first->student_id_number,
                    'course_code' => $first->course ?: 'N/A',
                    'particulars' => $group
                        ->map(fn ($c) => $c->quantity > 1 ? "{$c->particulars} x{$c->quantity}" : $c->particulars)
                        ->implode(', '),
                    'or_number' => $first->or_number,
                    'amount' => round((float) $group->sum('amount'), 2),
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

                return [
                    'id' => 'idsupply-' . $s->id,
                    'name' => $student ? $student->getFullNameAttribute() : 'Unknown Student',
                    'student_id_number' => $student->student_id_number ?? null,
                    'course_code' => ($student && $student->course) ? $student->course->course_code : 'N/A',
                    'particulars' => $s->quantity > 1 ? "{$name} x{$s->quantity}" : $name,
                    'or_number' => $s->or_number,
                    'amount' => (float) $s->amount,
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
     * Filed under a word rather than an O.R. number — an online payment.
     *
     * One test for both the ordering and the cash/online split, so the rows
     * below the divider are exactly the rows in the online total.
     */
    private function isOnline(array $row): bool
    {
        $or = trim((string) ($row['or_number'] ?? ''));

        return $or === ''
            || preg_match('/[A-Za-z]/', $or) === 1
            || preg_replace('/\D/', '', $or) === '';
    }
}
