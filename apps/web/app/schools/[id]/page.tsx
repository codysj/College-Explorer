import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ApiError, getSchool } from "@/lib/api";
import { schoolIdFromParam } from "@/lib/format";

type Props = { params: Promise<{ id: string }> };

async function load({ params }: Props) {
  const id = schoolIdFromParam((await params).id);
  if (id === null) notFound();
  return getSchool(id).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await load(props)).name };
}

export default async function SchoolPage(props: Props) {
  const school = await load(props);
  return (
    <div className="wrap py-8 md:py-12">
      <h1>{school.name}</h1>
      <p className="mt-2 text-ink-soft">{school.city}, {school.state}</p>
    </div>
  );
}
