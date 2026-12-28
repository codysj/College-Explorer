import { SchoolSearch } from "@/components/school-search";
import { LinkButton } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="wrap max-w-2xl py-12 md:py-20">
      <h1>We can’t find that page</h1>
      <p className="mt-3 text-ink-soft">The link may be old, or the college may not be one we cover. Try its name instead.</p>
      <SchoolSearch className="mt-6" />
      <LinkButton href="/explore" className="mt-6">Explore all colleges</LinkButton>
    </div>
  );
}
