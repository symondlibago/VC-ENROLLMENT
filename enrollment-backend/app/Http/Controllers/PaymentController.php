<?php

namespace App\Http\Controllers;

use App\Models\Payment;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Facades\DB; 
use App\Models\TermPayment;
use Illuminate\Support\Facades\Auth;

class PaymentController extends Controller
{
    /**
     * Display a listing of payments.
     */
    public function index()
    {
        // termPayments are included so a caller can work out each student's
        // outstanding balance (fees − discount − down payment − term payments).
        $payments = Payment::with(['preEnrolledStudent', 'enrollmentCode', 'termPayments'])->get();
        return response()->json([
            'success' => true,
            'data' => $payments
        ]);
    }

    /**
     * Store a newly created payment.
     */
    public function store(Request $request)
    {
        $validator = Validator::make($request->all(), [
            'pre_enrolled_student_id' => 'required|exists:pre_enrolled_students,id',
            'enrollment_code_id' => 'required|exists:enrollment_codes,id',
            'previous_account' => 'nullable|numeric|min:0',
            'registration_fee' => 'nullable|numeric|min:0',
            'tuition_fee' => 'nullable|numeric|min:0',
            'laboratory_fee' => 'nullable|numeric|min:0',
            'miscellaneous_fee' => 'nullable|numeric|min:0',
            'other_fees' => 'nullable|numeric|min:0',
            'bundled_program_fee' => 'nullable|numeric|min:0',
            'total_amount' => 'nullable|numeric|min:0',
            'payment_amount' => 'nullable|numeric|min:0',
            'discount' => 'nullable|numeric|min:0',
            'discount_deduction' => 'nullable|numeric|min:0',
            'remaining_amount' => 'nullable|numeric',
            'advance_payment' => 'nullable|numeric|min:0',
            // Last term's overpayment, already taken off total_amount
            'credit_applied' => 'nullable|numeric|min:0',
            'term_payment' => 'nullable|numeric|min:0',
            'payment_date' => 'nullable|date',
            'term_payments' => 'nullable|array',
            'term_payments.*.or_number' => 'nullable|string|max:255',
            'term_payments.*.amount' => 'required|numeric|min:0',
            'term_payments.*.payment_date' => 'required|date',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'errors' => $validator->errors()
            ], 422);
        }

        try {
            DB::beginTransaction();

            $payment = Payment::updateOrCreate(
                [
                    'pre_enrolled_student_id' => $request->input('pre_enrolled_student_id')
                ],
                [
                    'enrollment_code_id' => $request->input('enrollment_code_id'),
                    'previous_account' => $request->input('previous_account'),
                    'registration_fee' => $request->input('registration_fee'),
                    'tuition_fee' => $request->input('tuition_fee'),
                    'laboratory_fee' => $request->input('laboratory_fee'),
                    'miscellaneous_fee' => $request->input('miscellaneous_fee'),
                    'other_fees' => $request->input('other_fees'),
                    'bundled_program_fee' => $request->input('bundled_program_fee'),
                    'total_amount' => $request->input('total_amount'),
                    'payment_amount' => $request->input('payment_amount'),
                    'discount' => $request->input('discount'),
                    'discount_deduction' => $request->input('discount_deduction'),
                    'remaining_amount' => $request->input('remaining_amount'),
                    'advance_payment' => $request->input('advance_payment'),
                    'credit_applied' => $request->input('credit_applied', 0),
                    'term_payment' => $request->input('term_payment'),
                    'payment_date' => $request->input('payment_date'),
                ]
            );
            
            if ($request->has('term_payments') && is_array($request->input('term_payments'))) {

                $payment->loadMissing('preEnrolledStudent');
                $student = $payment->preEnrolledStudent;

                // Only the current term is touched; history stays put.
                $term = [
                    'year' => $student->year,
                    'semester' => $student->semester,
                    'school_year' => $student->school_year,
                ];

                $existing = TermPayment::where('payment_id', $payment->id)
                    ->where($term)
                    ->get();

                /*
                 | Matched up receipt by receipt rather than deleted and
                 | rebuilt wholesale.
                 |
                 | Rebuilding was simpler, but it meant that adding one
                 | payment destroyed and re-created every other payment in the
                 | term. Each kept its figures and lost its identity: a new
                 | row id, a new created_at, and — now that the system keeps a
                 | history — an entry claiming the cashier had just recorded a
                 | receipt that was taken weeks ago. The O.R. is what makes a
                 | payment that payment, so it is what rows are matched on.
                 */
                $kept = [];

                foreach ($request->input('term_payments') as $row) {
                    $orNumber = trim((string) ($row['or_number'] ?? ''));

                    // A blank O.R. identifies nothing, so it cannot be
                    // matched; it is written as a new receipt.
                    $match = $orNumber === '' ? null : $existing->first(
                        fn ($e) => trim((string) $e->or_number) === $orNumber
                            && !in_array($e->id, $kept, true),
                    );

                    if ($match) {
                        // Saves nothing to the history unless a figure really
                        // moved, which is how a correction is told apart from
                        // a re-save of the same list.
                        $match->fill([
                            'amount' => $row['amount'],
                            'payment_date' => $row['payment_date'],
                        ])->save();

                        $kept[] = $match->id;
                        continue;
                    }

                    $kept[] = TermPayment::create($term + [
                        'payment_id' => $payment->id,
                        'pre_enrolled_student_id' => $payment->pre_enrolled_student_id,
                        'or_number' => $row['or_number'],
                        'amount' => $row['amount'],
                        'payment_date' => $row['payment_date'],
                    ])->id;
                }

                // Whatever the cashier took off the list. Deleted one by one
                // rather than in a single statement so that each removal is a
                // recorded event — money leaving the day's collection is
                // exactly what the history exists to account for.
                $existing
                    ->reject(fn ($e) => in_array($e->id, $kept, true))
                    ->each
                    ->delete();
            }

            DB::commit(); 

            return response()->json([
                'success' => true,
                'data' => $payment->load('termPayments') // Return updated payment
            ], 200); 

        } catch (\Exception $e) {
            DB::rollBack(); 
            return response()->json([
                'success' => false,
                'message' => 'Failed to save payment.',
                'error' => $e->getMessage()
            ], 500);
        }
    }

    // The daily collections report lives in DailyCollectionController: it
    // covers INC receipts as well as term payments, so it is not a view of
    // this controller's table alone.

    public function getPaymentByStudent($student_id)
    {
        // Add `preEnrolledStudent` to the eager load
        $payment = Payment::with(['termPayments', 'preEnrolledStudent']) 
                         ->where('pre_enrolled_student_id', $student_id)
                         ->first();

        if (!$payment) {
            return response()->json([
                'success' => false,
                'message' => 'No payment record found for this student.'
            ], 404);
        }

        return response()->json([
            'success' => true,
            'data' => $payment
        ]);
    }

    /**
     * Get payment and term payment details for the authenticated student.
     */
    public function getPaymentForAuthenticatedStudent()
    {
        $user = Auth::user();

        if (!$user) {
            return response()->json([
                'success' => false,
                'message' => 'Unauthenticated.'
            ], 401);
        }

        // Find the PreEnrolledStudent record associated with the authenticated User
        $student = \App\Models\PreEnrolledStudent::where('user_id', $user->id)
                                                 ->where('enrollment_status', 'enrolled')
                                                 ->first();

        if (!$student) {
            return response()->json([
                'success' => false,
                'message' => 'No enrolled student record found for this user.'
            ], 404);
        }

        // Re-use the logic from getPaymentByStudent, but use the found student's ID
        $payment = Payment::with(['termPayments', 'preEnrolledStudent']) 
                         ->where('pre_enrolled_student_id', $student->id)
                         ->first();

        if (!$payment) {
            return response()->json([
                'success' => false,
                'message' => 'No payment record found for this student.'
            ], 404);
        }

        return response()->json([
            'success' => true,
            'data' => $payment
        ]);
    }

    /**
     * Display the specified payment.
     */
    public function show($id)
    {
        $payment = Payment::with(['preEnrolledStudent', 'enrollmentCode'])->find($id);
        
        if (!$payment) {
            return response()->json([
                'success' => false,
                'message' => 'Payment not found'
            ], 404);
        }

        return response()->json([
            'success' => true,
            'data' => $payment
        ]);
    }

    /**
     * Update the specified payment.
     */
    public function update(Request $request, $id)
    {
        $payment = Payment::find($id);
        
        if (!$payment) {
            return response()->json([
                'success' => false,
                'message' => 'Payment not found'
            ], 404);
        }

        $validator = Validator::make($request->all(), [
            'previous_account' => 'numeric|min:0',
            'registration_fee' => 'numeric|min:0',
            'tuition_fee' => 'numeric|min:0',
            'laboratory_fee' => 'numeric|min:0',
            'miscellaneous_fee' => 'numeric|min:0',
            'other_fees' => 'numeric|min:0',
            'bundled_program_fee' => 'numeric|min:0',
            'total_amount' => 'numeric|min:0',
            'payment_amount' => 'numeric|min:0',
            'discount' => 'numeric|min:0',
            'discount_deduction' => 'numeric|min:0',
            'remaining_amount' => 'numeric',
            'advance_payment' => 'numeric|min:0',
            'credit_applied' => 'numeric|min:0',
            'term_payment' => 'numeric|min:0',
            'payment_date' => 'date',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'errors' => $validator->errors()
            ], 422);
        }

        $payment->update($request->all());
        
        return response()->json([
            'success' => true,
            'data' => $payment
        ]);
    }

    /**
     * Remove the specified payment.
     */
    public function destroy($id)
    {
        $payment = Payment::find($id);
        
        if (!$payment) {
            return response()->json([
                'success' => false,
                'message' => 'Payment not found'
            ], 404);
        }

        $payment->delete();
        
        return response()->json([
            'success' => true,
            'message' => 'Payment deleted successfully'
        ]);
    }
}