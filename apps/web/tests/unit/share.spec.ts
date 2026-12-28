import { expect, test } from "@playwright/test";

import { decodeShare, encodeShare, type SharedSchool } from "@/lib/share";
import { newItem } from "@/lib/workspace";

const schools: SharedSchool[] = [
  { school_id: 110662, status: "applying", plan: "EA", deadline: "2026-11-01" },
  { school_id: 204796, status: "considering", plan: null, deadline: null },
];

async function encodeRaw(text: string) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return "1." + Buffer.from(await new Response(stream).arrayBuffer()).toString("base64url");
}

test("a list survives the round trip", async () => {
  const code = await encodeShare({ title: "Maya’s list, año 1", schools });
  expect(code).toMatch(/^1\.[\w-]+$/);
  expect(await decodeShare(`#${code}`)).toEqual({ title: "Maya’s list, año 1", schools });
});

test("punctuation and tracking added after a link are ignored", async () => {
  const code = await encodeShare({ schools });
  for (const tail of [".", ")", "&fbclid=1", " "]) expect((await decodeShare(code + tail))?.schools, tail).toEqual(schools);
});

test("notes, offers, and names never enter the link", async () => {
  const item = { ...newItem({ school_id: 5, name: "Secret U" }), notes: "worried about money" };
  const decoded = await decodeShare(await encodeShare({ schools: [item] }));
  expect(Object.keys(decoded!.schools[0]).sort()).toEqual(["deadline", "plan", "school_id", "status"]);
});

test("malformed input is refused, not thrown", async () => {
  const good = await encodeShare({ schools });
  const inputs = [
    "", "#", "1.", "2.abc", "1.!!!!", good.slice(0, -6), good.replace("1.", ""), "1." + "A".repeat(9_000),
    await encodeRaw("not json"), await encodeRaw("null"), await encodeRaw('{"s":[]}'), await encodeRaw('{"s":[7]}'),
    await encodeRaw('{"s":[["<script>",0,0,""]]}'),
    await encodeRaw(JSON.stringify({ s: Array.from({ length: 61 }, (_, i) => [i + 1, 0, -1, ""]) })),
    // A small link that inflates to 5 MB.
    await encodeRaw(`{"t":"${" ".repeat(5_000_000)}","s":[[1,0,-1,""]]}`),
  ];
  for (const input of inputs) expect(await decodeShare(input), input.slice(0, 40)).toBeNull();
});

test("unknown values fall back instead of breaking the list", async () => {
  const code = await encodeRaw('{"s":[[9,99,99,"2026-02-31"],[9,1,0,"2026-11-01"]]}');
  expect(await decodeShare(code)).toEqual({
    title: "", schools: [{ school_id: 9, status: "applying", plan: "ED", deadline: "2026-11-01" }],
  });
});
