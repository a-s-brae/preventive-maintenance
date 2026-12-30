import Link from "@/components/link";
import { requireUser } from "@/auth";
import { db } from "@/lib/db";
import { setGuideHidden } from "@/lib/actions";
import { showsGuide } from "@/lib/onboarding";
import { ROLE_HELP, ROLE_LABEL } from "@/lib/permissions";
import { Icon } from "@/components/icons";
import { Card, PageHeader } from "@/components/ui";
import { Legend, REQUEST_STEPS, Steps, WORK_ORDER_STEPS, WorkFlow } from "@/components/work-flow";
import { SubmitButton } from "@/components/form";

export const dynamic = "force-dynamic";

type Section = { id: string; title: string; body: React.ReactNode };

const B = ({ children }: { children: React.ReactNode }) => <strong className="font-medium text-ink">{children}</strong>;

function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="space-y-2">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="mt-2 size-1 shrink-0 rounded-full bg-neutral-400" aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** The guide: how PM System works, for the role you have. */
export default async function HelpPage() {
  const user = await requireUser();
  const me = await db.user.findUnique({ where: { id: user.id }, select: { guideHiddenAs: true } });
  const guideHidden = !showsGuide({ role: user.role, guideHiddenAs: me?.guideHiddenAs ?? null });
  const sections = user.role === "REQUESTER" ? requesterSections() : staffSections(user.role === "ADMIN");

  return (
    <>
      <PageHeader title="Help & guide">
        {guideHidden && (
          <form action={setGuideHidden.bind(null, false)}>
            <SubmitButton className="btn-secondary">
              Show getting started
            </SubmitButton>
          </form>
        )}
        <Link href="/?tour=1" className="btn-primary">
          <Icon name="play" className="size-4" />
          Take the tour
        </Link>
      </PageHeader>

      <div className="grid gap-6 @4xl:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="self-start @4xl:sticky @4xl:top-20">
          <div className="mb-1 px-2 text-sm text-neutral-500">On this page</div>
          <ul className="space-y-0.5">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block rounded-lg px-2 py-1.5 text-sm text-ink transition-colors hover:bg-neutral-900/5">
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-6">
          {sections.map((s) => (
            <div key={s.id} id={s.id} className="scroll-mt-20">
              <Card title={s.title}>
                <div className="space-y-3 text-sm text-neutral-700">{s.body}</div>
              </Card>
            </div>
          ))}
          <p className="text-sm text-neutral-500">
            Signed in as {ROLE_LABEL[user.role]} ({user.email}). Something unclear? Ask your admin.
          </p>
        </div>
      </div>
    </>
  );
}

function requesterSections(): Section[] {
  return [
    {
      id: "report",
      title: "Reporting a problem",
      body: (
        <>
          <p>
            Press <B>Report a problem</B>, pick the machine, and say what&apos;s wrong and how urgent it is. If it can&apos;t run, tick{" "}
            <B>The machine is down</B>. That gets attention fastest.
          </p>
          <Steps steps={REQUEST_STEPS} />
        </>
      ),
    },
    {
      id: "qr",
      title: "Reporting from your phone",
      body: (
        <p>
          Point your phone camera at the QR label on a machine and open the link. The report form opens with the machine filled in. You may have to
          sign in the first time.
        </p>
      ),
    },
    {
      id: "follow",
      title: "Following your requests",
      body: (
        <>
          <p>Your home page shows where each one is:</p>
          <Bullets
            items={[
              <>
                <B>Waiting for review</B> — maintenance hasn&apos;t looked at it yet.
              </>,
              <>
                <B>Approved</B> — it&apos;s now a work order, and you can see when it&apos;s done.
              </>,
              <>
                <B>Rejected</B> — with the reason why (for example, it was already being fixed).
              </>,
            ]}
          />
          <p>The bell at the top tells you when anything changes.</p>
        </>
      ),
    },
    {
      id: "role",
      title: "On the maintenance team?",
      body: (
        <p>
          New people start as Requesters. If you do maintenance work, ask an admin to make you a <B>Technician</B>.
        </p>
      ),
    },
  ];
}

function staffSections(admin: boolean): Section[] {
  const sections: Section[] = [
    {
      id: "how-it-works",
      title: "How work flows",
      body: (
        <>
          <WorkFlow />
          <Bullets
            items={[
              <>
                <B>PM schedules</B> say what to do and how often. When one comes due, it makes a <B>work order</B>.
              </>,
              <>
                <B>Requests</B> are problems people report. An admin approves one into a work order, or rejects it with a reason.
              </>,
              <>
                You can also make a work order yourself with <B>+ New</B>.
              </>,
              <>
                Completed work goes into the machine&apos;s <B>history</B> and the <B>reports</B>, and sets a PM&apos;s next due date.
              </>,
            ]}
          />
        </>
      ),
    },
    {
      id: "roles",
      title: "Who can do what",
      body: (
        <>
          <dl className="divide-y divide-neutral-200/70">
            {(["ADMIN", "TECH", "REQUESTER"] as const).map((r) => (
              <div key={r} className="grid gap-1 py-2.5 @2xl:grid-cols-[8rem_1fr]">
                <dt className="font-medium text-ink">{ROLE_LABEL[r]}</dt>
                <dd>{ROLE_HELP[r]}</dd>
              </div>
            ))}
          </dl>
          <p>
            The first person to sign in becomes an admin. Everyone after starts as a Requester until an admin changes their role on <B>People</B>.
          </p>
        </>
      ),
    },
    {
      id: "work-orders",
      title: "Doing a work order",
      body: (
        <>
          <Steps steps={WORK_ORDER_STEPS} />
          <Bullets
            items={[
              <>Checklist answers save as you enter them. The first one marks the work order In progress.</>,
              <>
                Readings outside their limits are flagged as you type. If anything fails, completing the work order offers a <B>follow-up repair</B>.
              </>,
              <>
                Several people can run timers at once. Forgot yours? Use <B>+ Add time</B>.
              </>,
              <>Parts you add come out of stock, and go back if you remove them.</>,
              <>
                Waiting on parts? <B>Put on hold</B>, then <B>Resume</B>.
              </>,
              <>
                If the machine was down, tick that it&apos;s running again when you complete. Need paper? <B>More → Print record</B>.
              </>,
            ]}
          />
        </>
      ),
    },
    {
      id: "due",
      title: "Due dates and PM schedules",
      body: (
        <>
          <Legend />
          <Bullets
            items={[
              <>
                A PM can repeat by <B>calendar</B> (every N days, weeks, months or years), by <B>usage</B> (every N hours, cycles or miles), or{" "}
                <B>both</B>, whichever comes first.
              </>,
              <>
                The next date is counted <B>from when it was done</B>, or kept on a <B>fixed calendar</B> (say, the 1st of every month).
              </>,
              <>
                Its work order appears a week ahead by default (less for short intervals), or in the last tenth of a usage interval. Need it sooner? Use{" "}
                <B>Start early</B> on PM schedules.
              </>,
              <>Usage PMs need meter readings. Record them on the machine, or when completing work.</>,
              <>
                Last reading typed too high? {admin ? "Correct it" : "An admin can correct it"} on the machine&apos;s <B>Meter</B> tab; the PMs counted from it are put right too.
              </>,
            ]}
          />
        </>
      ),
    },
    {
      id: "requests",
      title: "Requests",
      body: (
        <>
          <Steps steps={REQUEST_STEPS} />
          <p>
            {admin
              ? "Review them under Requests: approve into a work order, or reject with a reason. The person who reported it is told either way."
              : "Admins review them under Requests. You can report problems too, with + New → Report a problem."}
          </p>
        </>
      ),
    },
    {
      id: "equipment",
      title: "Equipment, downtime and QR labels",
      body: (
        <Bullets
          items={[
            <>
              Equipment sits in <B>locations</B> (plant → area → line). Parts you maintain separately can sit under a machine, like a dryer under its
              compressor.
            </>,
            <>
              When a machine stops, press <B>Mark down</B> (or tick it on a request or repair). Press <B>Mark back up</B> when it runs. Downtime adds up on
              its Downtime tab and in the reports.
            </>,
            <>
              Give each machine a photo: open it and press <B>Add photo</B>. On a phone you can take one there and then.
            </>,
            <>
              Keep manuals and nameplate photos on the machine&apos;s <B>Files</B> tab.
            </>,
            <>
              Sold or scrapped a machine? Admins open it and pick <B>More → Remove equipment</B>. It leaves the lists and its PMs stop, but its history
              stays. <B>Show removed</B> on the Equipment page finds it again, and it can be put back.
            </>,
            <>
              Every machine has its own <B>tag</B>, like AS-0014. The app gives it when you add the machine, and never uses a number twice. The tag
              says which machine it is; the app says where it is and what it is, so a machine keeps its tag when it moves.
            </>,
            <>
              <B>QR labels</B> (Equipment → More → Print QR labels): staff scanning one go straight to the machine; anyone else gets the report form
              with it filled in.
            </>,
          ]}
        />
      ),
    },
    {
      id: "parts",
      title: "Parts and stock",
      body: (
        <p>
          Set a low-stock level and admins are told when it&apos;s reached. Use <B>Restock</B> when parts arrive and <B>Set count</B> after counting the
          shelf. Every change is in the part&apos;s history.
        </p>
      ),
    },
    {
      id: "contacts",
      title: "Contacts",
      body: (
        <p>
          Who to call for the building, like the electrician or the alarm company. Tap a number to call it. Admins edit the list.
        </p>
      ),
    },
    {
      id: "reports",
      title: "Reports",
      body: (
        <Bullets
          items={[
            <>
              <B>PMs done on time</B>: PMs due in the date range that were finished by their due date. Open ones past due count as missed.
            </>,
            <>
              <B>Average repair time</B> (MTTR): how long a breakdown lasts on average. The Excel export also has MTBF, how long equipment runs between
              breakdowns.
            </>,
            <>
              <B>Cost</B>: parts used, plus labor if you enter an hourly rate. <B>More → Export</B> gives the numbers in Excel.
            </>,
          ]}
        />
      ),
    },
    {
      id: "notifications",
      title: "Notifications and daily email",
      body: (
        <Bullets
          items={[
            <>
              <B>The bell</B>: work assigned to you and PMs due for you
              {admin ? ", plus new requests, follow-up repairs, low parts and new people" : ""}.
            </>,
            <>
              <B>Daily email</B>: what&apos;s overdue or due soon, each weekday morning, for technicians and admins. It starts once email is set up, and
              admins turn it on or off for each person under People.
            </>,
          ]}
        />
      ),
    },
    {
      id: "finding",
      title: "Finding things fast",
      body: (
        <Bullets
          items={[
            <>
              <B>Search</B> (top bar, or <kbd className="rounded bg-neutral-100 px-1 text-xs">⌘K</kbd> /{" "}
              <kbd className="rounded bg-neutral-100 px-1 text-xs">Ctrl K</kbd>) finds work orders, machines, parts and requests by name, tag, serial or
              number.
            </>,
            <>
              <B>Favorites</B>: star any page (<Icon name="star" className="inline size-4" /> in the top bar), filters included, to keep it in the sidebar. <B>Recent</B> lists the
              records you opened.
            </>,
            <>Export, import and print are under each page&apos;s <B>More</B> menu.</>,
            <>The panel buttons in the top bar show or hide the sidebar and the team&apos;s latest activity.</>,
          ]}
        />
      ),
    },
  ];
  if (admin) {
    sections.splice(1, 0, {
      id: "setup",
      title: "Setting up (admins)",
      body: (
        <>
          <ol className="space-y-2">
            {[
              ["Locations", "your plant, then its areas and lines.", "/locations"],
              ["Equipment", "add machines one by one, or import a list from Excel (Equipment → More → Import).", "/assets"],
              ["PM schedules", "on each machine's page: what to do, how often, and its checklist. Reuse checklists with templates.", "/pm"],
              ["Parts", "optional: the spares you keep, with low-stock levels.", "/parts"],
              ["People", "add your team, each with a role. Email them an invite, or set a starting password.", "/people"],
              ["QR labels", "print and stick them on machines so anyone can report a problem.", "/print/labels"],
            ].map(([what, text, href], i) => (
              <li key={what} className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-medium text-white">{i + 1}</span>
                <span>
                  <Link href={href} className="font-medium text-ink hover:underline" {...(href.startsWith("/print") && { target: "_blank" })}>
                    {what}
                  </Link>{" "}
                  — {text}
                </span>
              </li>
            ))}
          </ol>
          <p>Your dashboard ticks these off as you go. On an empty system, it can also load sample equipment to try.</p>
        </>
      ),
    });
  }
  return sections;
}
