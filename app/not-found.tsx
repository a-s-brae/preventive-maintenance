import Link from "@/components/link";
import { Logo } from "@/components/logo";
import { TabTitle } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-4 py-24 text-center">
      <TabTitle>Not found</TabTitle>
      <Logo className="mx-auto mb-8 h-6" />
      <h1 className="page-title">Page not found</h1>
      <Link href="/" className="btn-primary mt-6">Back to dashboard</Link>
    </main>
  );
}
