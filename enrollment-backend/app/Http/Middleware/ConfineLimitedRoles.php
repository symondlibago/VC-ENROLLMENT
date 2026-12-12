<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Keeps a narrow role inside the handful of endpoints it was hired for.
 *
 * Most of this API is gated on being signed in and nothing more, which is fine
 * for the desks that need the run of the system. It is not fine for an account
 * created for one task: hiding the other pages in the menu hides buttons, not
 * routes, and a signed-in browser can ask for anything.
 *
 * So for the roles named below the rule is inverted — everything is refused
 * except what is listed. A new confined role is a new entry in this map, not
 * an audit of two hundred routes, and a route added elsewhere in the system
 * is out of their reach by default rather than in it.
 */
class ConfineLimitedRoles
{
    /**
     * role => the only requests it may make.
     *
     * Each entry is a Laravel `request->is()` path pattern, optionally
     * prefixed with the methods allowed on it:
     *
     *     'api/historical-payments/*'     any method
     *     'GET api/courses'               GET only
     *     'GET|POST api/sections'         either, nothing else
     *
     * The prefix matters more than it looks. Without it, letting a role read
     * `api/sections` also lets it POST and DELETE there, because a path
     * pattern says nothing about the verb — which is how a read-only
     * allowance quietly becomes the run of a resource.
     *
     * Each list opens with EVERY_ACCOUNT — the handful of endpoints any
     * signed-in account needs to exist at all — and then names the work.
     */
    private const CONFINED = [
        'Student Assistant' => [
            ...self::EVERY_ACCOUNT,
            // The work itself
            'api/historical-payments',
            'api/historical-payments/*',
            // Typing up what comes back from a career-guidance visit
            'api/career-guidance/*',
            // Only so the course box can suggest current codes. GET, because
            // `api/courses` on its own would also have allowed creating and
            // deleting them.
            'GET api/courses',
        ],
        /*
         | Runs the career-guidance talks.
         |
         | The contact book is theirs to write. Dashboard and Students are
         | theirs to READ — marketing needs to see who enrolled and what the
         | intake looks like to know whether the talks are working, but a
         | marketing account has no business creating a section or moving a
         | student between them, so the writes those pages can make are not
         | listed here. Those buttons will answer 403 if anyone presses them.
         */
        'Marketing' => [
            ...self::EVERY_ACCOUNT,
            // Their own desk, read and write
            'api/career-guidance/*',
            // Everything below is read-only
            'GET api/courses',
            'GET api/enrolled-students',
            'GET api/enrollments',
            'GET api/sections',
            'GET api/sections/*',
            'GET api/section-gaps',
            'GET api/management/grading-periods',
        ],
    ];

    /**
     * What any signed-in account needs to exist at all: know who it is,
     * change its own password, and sign out.
     */
    private const EVERY_ACCOUNT = [
        'api/user',
        'api/logout',
        'api/user/profile',
        'api/user/password',
        'api/user/pin',
        'api/user/profile/verify-email-change',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if (!$user) {
            return $next($request);
        }

        $allowed = self::CONFINED[$user->role] ?? null;

        // Not a confined role: the ordinary rules apply.
        if ($allowed === null) {
            return $next($request);
        }

        foreach ($allowed as $pattern) {
            if ($this->permits($request, $pattern)) {
                return $next($request);
            }
        }

        return response()->json([
            'success' => false,
            'message' => 'This account does not have access to that part of the system.',
        ], 403);
    }

    /**
     * Whether one entry in a role's list covers this request.
     *
     * An entry with no method prefix covers every method, which is what the
     * lists meant before prefixes existed — so adding them changed nothing
     * that was already written.
     */
    private function permits(Request $request, string $pattern): bool
    {
        $parts = explode(' ', $pattern, 2);

        if (count($parts) === 2) {
            [$methods, $path] = $parts;

            if (!in_array($request->method(), explode('|', strtoupper($methods)), true)) {
                return false;
            }
        } else {
            $path = $pattern;
        }

        return $request->is($path);
    }
}
