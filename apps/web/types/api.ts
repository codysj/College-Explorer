// API types come from the backend's OpenAPI schema. `types/openapi.json` is exported by
// `python apps/api/scripts/export_openapi.py` and `types/api.gen.ts` is generated from it by
// `npm run generate:api-types`; CI fails if either drifts. Only these aliases are written by hand.
import type { components } from "./api.gen";

type Schemas = components["schemas"];

export type StudentProfile = Schemas["StudentProfile"];
export type Weights = Required<Schemas["Weights"]>;
export type Income = NonNullable<StudentProfile["income"]>;
export type Want = NonNullable<StudentProfile["wants"]>[number];
export type Strategy = NonNullable<StudentProfile["strategy"]>;

export type SearchRequest = Schemas["SearchRequest"];
export type SearchFilters = Schemas["SearchFilters"];
export type SearchResponse = Schemas["SearchResponse"];
export type SortKey = NonNullable<SearchRequest["sort"]>;
export type InterpretResponse = Schemas["InterpretResponse"];
export type SchoolCard = Schemas["SchoolCard"];
export type SchoolSuggestion = Schemas["SchoolSuggestion"];
export type MapPoint = Schemas["MapPoint"];
export type CostEstimate = Schemas["CostEstimate"];
export type Chance = Schemas["Chance"];
export type Band = Chance["band"];
export type Fit = Schemas["Fit"];
export type Category = Schemas["CategoryFit"]["category"];
export type MajorOutcome = Schemas["MajorOutcome"];

export type SchoolProfile = Schemas["SchoolProfile"];
export type ProgramOutcome = Schemas["ProgramOutcome"];
export type NationalMedians = Schemas["NationalMedians"];
export type ScoreRange = Schemas["ScoreRange"];
export type TestPolicy = Schemas["Admissions"]["test_policy"];
export type SimilarSchoolsResponse = Schemas["SimilarSchoolsResponse"];
export type SimilarSchool = Schemas["SimilarSchool"];
export type SimilarVariant = SimilarSchoolsResponse["variant"];
export type Region = SchoolCard["region"];
export type Setting = NonNullable<SchoolCard["setting"]>;
export type Size = NonNullable<SchoolCard["size"]>;
export type Control = SchoolCard["control"];
export type Focus = Schemas["Campus"]["focus"][number];

export type Meta = Schemas["MetaResponse"];
export type Major = Schemas["MajorOption"];
export type SchoolIndexEntry = Schemas["SchoolIndexEntry"];

export type EventName = Schemas["EventCreate"]["event"];
export type UsageSummary = Schemas["UsageSummary"];
export type WorkspaceWrite = Schemas["WorkspaceWrite"];
export type WorkspaceCreated = Schemas["WorkspaceCreated"];
export type WorkspaceSaved = Schemas["WorkspaceSaved"];
export type WorkspaceRead = Schemas["WorkspaceRead"];
