import Link from "@/components/link";
import { TabTitle } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-4 py-24 text-center">
      <TabTitle>Not found</TabTitle>
      <h1 className="text-xl font-semibold">Not found</h1>
      <Link href="/" className="link mt-4 inline-block">Back to dashboard</Link>
    </main>
  );
}
