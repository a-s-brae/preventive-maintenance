"use client";

import NextLink, { useLinkStatus } from "next/link";
import { createPortal } from "react-dom";

/** next/link, plus a thin bar across the top while the page is on its way. Use this
 *  instead of next/link. (A menu that closes on click must stay mounted, or the bar goes with it.) */
export default function Link({ children, ...props }: React.ComponentProps<typeof NextLink>) {
  return (
    <NextLink {...props}>
      {children}
      <LoadingBar />
    </NextLink>
  );
}

function LoadingBar() {
  const { pending } = useLinkStatus();
  return pending && createPortal(<div className="loading-bar" role="progressbar" aria-label="Loading page" />, document.body);
}
