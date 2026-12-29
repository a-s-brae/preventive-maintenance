import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";

const LOST = "Couldn't reach PM System, so this may not have saved. Everything you entered is still here: check your connection and try again.";
const BROKE = "Something went wrong, so this may not have saved. Everything you entered is still here: try again, and tell an admin if it keeps happening.";
export const UPDATED = "PM System was updated while this page was open. Copy anything you need from this page, reload it, and try again.";

/** Runs a server action so that a lost connection comes back as an error to show.
 *  Left alone, it would replace the page, and what was typed, with the error page. */
export function keepOnFailure<A extends unknown[], R>(action: (...args: A) => Promise<R>): (...args: A) => Promise<R | { error: string }> {
  return async (...args) => {
    try {
      return await action(...args);
    } catch (e) {
      unstable_rethrow(e); // a redirect: that's how a successful save moves on
      console.error(e);
      if (unstable_isUnrecognizedActionError(e)) return { error: UPDATED };
      // An error on the server carries a digest; a failed connection doesn't.
      return { error: e instanceof Error && "digest" in e ? BROKE : LOST };
    }
  };
}
