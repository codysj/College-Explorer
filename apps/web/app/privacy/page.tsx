import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Section } from "@/components/school/parts";

import { Erase } from "./erase";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What College Explorer keeps on your device, what it sends when you search, and how to delete it. No accounts, no cookies, no ads.",
  alternates: { canonical: "/privacy" },
};

/* Every claim here describes the code. When one stops being true, change the page or the code. tests/about.spec.ts checks some. */
export default function PrivacyPage() {
  return (
    <>
      <div className="wrap pb-10 pt-8 md:pb-14 md:pt-12">
        <h1>Privacy</h1>
        <p className="mt-4 max-w-[42rem] text-lg text-ink-soft">
          There are no accounts, no ads, and no cookies, and nothing you enter is sold or shared. This is what is kept, where, and
          how to delete it.
        </p>
      </div>

      <Section id="device" title="What stays on your device">
        <Points>
          <>Your answers, list, notes, deadlines, and award letters are saved in this browser. We don’t have a copy unless you turn on sync.</>
          <>Award letters are compared on your device. The amounts aren’t sent to us unless you turn on sync.</>
          <>Anyone who uses this browser can see what’s saved. On a shared computer, erase it when you’re done.</>
        </Points>
        <div className="mt-6"><Erase /></div>
      </Section>

      <Section id="search" title="What is sent when you search">
        <Points>
          <>
            To rank colleges and estimate your price, your browser sends us your answers: major, home state, the first three digits of your
            ZIP code, income range, budget, test scores, and preferences. We work out the result and forget them. They aren’t saved or logged.
          </>
          <>
            To show colleges you saved, it asks for them by number. Your notes, deadlines, and award letters aren’t part of that.
          </>
          <>
            Words you type in the search box and filters you pick on Explore become part of the page’s address. That puts them in your
            browser history, and they can appear in our web host’s logs.
          </>
        </Points>
      </Section>

      <Section id="sync" title="If you turn on sync">
        <Points>
          <>We store a copy of your answers and list, including notes and award letters, so your other devices can load it.</>
          <>
            It is filed under a random code. We keep only a scrambled form of that code, so we can’t recover it for you. Anyone who has the
            code can see and change your list.
          </>
          <>
            The code doesn’t encrypt the copy, so the people who run this site could technically read it. Nothing in it says who you are
            unless you wrote it in a note.
          </>
          <>
            To delete it, open <Link className="link" href="/list">My list</Link>, choose “Use on another device”, then “Delete the synced
            copy”. It’s removed from our database right away. Copies nobody has changed for a year are cleared out too.
          </>
        </Points>
      </Section>

      <Section id="share" title="When you share a list">
        <Points>
          <>
            The list is packed into the link itself, after the # sign. Browsers don’t send that part to websites, so we don’t receive or
            store the link.
          </>
          <>
            It holds the list’s name, the colleges, and each one’s status, application plan, and deadline. It leaves out your answers, scores,
            income, notes, and award letters.
          </>
          <>Anyone who gets the link can open it, and it can’t be taken back.</>
        </Points>
      </Section>

      <Section id="counting" title="How we count visitors">
        <Points>
          <>
            We count visits and a few actions, such as opening or saving a college. Each count records the action, the time, and which college.
            It never includes your answers or anything you typed.
          </>
          <>
            To count people and not clicks, we turn your IP address, browser type, and the date into a short code. The code changes every
            day, so the counts don’t show whether you came back. Your IP address isn’t saved with them.
          </>
          <>If your browser sends the Global Privacy Control signal, we don’t count you at all.</>
          <>The counts have no names in them, and we keep them without an end date.</>
        </Points>
      </Section>

      <Section id="others" title="Other companies">
        <Points>
          <>This site loads no ads, trackers, fonts, or scripts from anyone else.</>
          <>
            The companies that host the site and its database handle every request. Like any web host, they may keep ordinary logs: your IP
            address, browser, the page’s address, and the time.
          </>
          <>
            Our own server’s log notes the kind of request and whether it worked. To stop abuse, the server also holds a scrambled form of your IP
            address in memory. It isn’t written down.
          </>
          <>Links to a college’s website take you to that college, which has its own policy.</>
        </Points>
        <p className="mt-6">
          You can check all of this in the <a className="link" href="https://github.com/codysj/College-Explorer">source code</a>, and{" "}
          <a className="link" href="https://github.com/codysj/College-Explorer/issues">ask a question there</a>. Questions there are public.
        </p>
      </Section>
    </>
  );
}

const Points = ({ children }: { children: ReactNode[] }) => (
  <ul className="max-w-[44rem] divide-y divide-rule border-y border-rule">
    {children.map((point, index) => <li key={index} className="py-4">{point}</li>)}
  </ul>
);
