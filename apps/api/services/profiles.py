from schemas.schools import (
    Admissions,
    Campus,
    Costs,
    MajorOption,
    MetaResponse,
    Outcomes,
    ProgramOutcome,
    SchoolIndexEntry,
    SchoolProfile,
    ScoreRange,
    StudentBody,
)
from services.corpus import INCOME_COLUMNS, Corpus
from services.ranking import RANKING_VERSION


def build_index(corpus: Corpus) -> list[SchoolIndexEntry]:
    return [SchoolIndexEntry(school_id=s.id, slug=s.slug, name=s.name, state=s.state) for s in corpus.schools]


def build_meta(corpus: Corpus) -> MetaResponse:
    return MetaResponse(
        data_version=corpus.version,
        refreshed_at=corpus.refreshed_at.isoformat(),
        ranking_version=RANKING_VERSION,
        school_count=len(corpus.schools),
        program_count=corpus.program_count,
        majors=[MajorOption(slug=m.slug, label=m.label, family=m.family) for m in corpus.majors.values()],
        states=sorted({s.state for s in corpus.schools}),
        national=corpus.national,
        reporting_years=dict(corpus.reporting_years),
    )


def build_profile(corpus: Corpus, school_id: int) -> SchoolProfile | None:
    s = corpus.by_id.get(school_id)
    if s is None:
        return None
    return SchoolProfile(
        school_id=s.id,
        slug=s.slug,
        name=s.name,
        nicknames=list(s.nicknames),
        city=s.city,
        state=s.state,
        region=s.region,
        latitude=s.latitude,
        longitude=s.longitude,
        control=s.control,
        setting=s.setting,
        website=s.website,
        admissions=Admissions(
            admission_rate=s.admission_rate,
            open_admission=s.open_admission,
            test_policy=s.test_policy,
            sat_reading=_range(s.sat_reading_25, s.sat_reading_75),
            sat_math=_range(s.sat_math_25, s.sat_math_75),
            act=_range(s.act_25, s.act_75),
        ),
        costs=Costs(
            cost_of_attendance=s.cost_of_attendance,
            tuition_in_state=s.tuition_in_state,
            tuition_out_of_state=s.tuition_out_of_state,
            net_price=s.net_price,
            net_price_by_income={bracket: getattr(s, column) for bracket, column in INCOME_COLUMNS.items()},
            average_grant=s.average_grant,
            pell_share=s.pell_share,
            median_debt=s.median_debt,
            price_calculator_url=s.price_calculator_url,
        ),
        outcomes=Outcomes(
            graduation_rate=s.graduation_rate,
            graduation_rate_4yr=s.graduation_rate_4yr,
            retention_rate=s.retention_rate,
            median_earnings=s.median_earnings,
        ),
        students=StudentBody(
            undergraduates=s.undergraduates,
            size=s.size,
            women_share=s.women_share,
            first_generation_share=s.first_generation_share,
            race_ethnicity=dict(s.race_ethnicity),
        ),
        campus=Campus(
            housing=s.housing,
            athletics_division=s.athletics_division,
            student_faculty_ratio=s.student_faculty_ratio,
            research_level=s.research_level,
            focus=list(s.focus),
            religious_affiliation=s.religious_affiliation,
        ),
        programs=[
            ProgramOutcome(
                cip4=p.cip4,
                title=p.title,
                major=p.major,
                earnings=p.earnings,
                earnings_national=p.earnings_national,
                debt=p.debt,
            )
            for p in s.programs
        ],
        national=corpus.national,
        reporting_years=dict(corpus.reporting_years),
        data_version=corpus.version,
    )


def _range(low: int | None, high: int | None) -> ScoreRange | None:
    return None if low is None or high is None else ScoreRange(low=low, high=high)
