from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Float, ForeignKey, Integer, String, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


def rate(name: str) -> CheckConstraint:
    return CheckConstraint(f"{name} BETWEEN 0 AND 1", name=f"ck_schools_{name}")


class Dataset(Base):
    """One row per loaded release: which data this database is serving and how old it is."""

    __tablename__ = "datasets"

    version: Mapped[str] = mapped_column(String(40), primary_key=True)
    refreshed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    loaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    # Metric group -> the year or cohort its numbers describe.
    reporting_years: Mapped[dict[str, str]] = mapped_column(JSONB)


class School(Base):
    """One row per college. NULL always means "not published", never zero."""

    __tablename__ = "schools"
    __table_args__ = (
        CheckConstraint("control IN ('public', 'private')", name="ck_schools_control"),
        CheckConstraint("setting IN ('city', 'suburb', 'town', 'rural')", name="ck_schools_setting"),
        *(rate(name) for name in (
            "admission_rate", "graduation_rate", "graduation_rate_4yr", "retention_rate", "pell_share",
            "women_share", "first_generation_share",
        )),
    )

    # The federal IPEDS UNITID, so links and saved lists survive a reload (decision D9).
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    name: Mapped[str] = mapped_column(String(200))
    nicknames: Mapped[list[str]] = mapped_column(ARRAY(String), server_default="{}")
    city: Mapped[str] = mapped_column(String(100))
    state: Mapped[str] = mapped_column(String(2))
    region: Mapped[str] = mapped_column(String(20))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    control: Mapped[str] = mapped_column(String(10))
    setting: Mapped[str | None] = mapped_column(String(10))
    website: Mapped[str | None]
    price_calculator_url: Mapped[str | None]

    undergraduates: Mapped[int | None]
    women_share: Mapped[float | None]
    first_generation_share: Mapped[float | None]
    pell_share: Mapped[float | None]
    race_ethnicity: Mapped[dict[str, float]] = mapped_column(JSONB, server_default="{}")

    admission_rate: Mapped[float | None]
    open_admission: Mapped[bool] = mapped_column(server_default=text("false"))
    test_policy: Mapped[str] = mapped_column(String(20), server_default="unknown")
    sat_reading_25: Mapped[int | None]
    sat_reading_75: Mapped[int | None]
    sat_math_25: Mapped[int | None]
    sat_math_75: Mapped[int | None]
    act_25: Mapped[int | None]
    act_75: Mapped[int | None]

    cost_of_attendance: Mapped[int | None]
    tuition_in_state: Mapped[int | None]
    tuition_out_of_state: Mapped[int | None]
    net_price: Mapped[int | None]
    # Net price by family income. In-state students only at public schools, like net_price.
    net_price_0_30k: Mapped[int | None]
    net_price_30_48k: Mapped[int | None]
    net_price_48_75k: Mapped[int | None]
    net_price_75_110k: Mapped[int | None]
    net_price_110k_plus: Mapped[int | None]
    average_grant: Mapped[int | None]
    median_debt: Mapped[int | None]

    graduation_rate: Mapped[float | None]
    graduation_rate_4yr: Mapped[float | None]
    retention_rate: Mapped[float | None]
    median_earnings: Mapped[int | None]

    student_faculty_ratio: Mapped[float | None]
    housing: Mapped[bool | None]
    athletics_division: Mapped[str | None] = mapped_column(String(10))
    research_level: Mapped[str | None] = mapped_column(String(12))
    # Subset of: hbcu, hispanic_serving, tribal, womens, religious.
    focus: Mapped[list[str]] = mapped_column(ARRAY(String), server_default="{}")
    religious_affiliation: Mapped[str | None]
    # Share of degrees by broad field, for comparing what schools are about.
    program_mix: Mapped[dict[str, float]] = mapped_column(JSONB, server_default="{}")


class SchoolProgram(Base):
    """A bachelor's program at a school. A row means it is offered; the numbers are often suppressed."""

    __tablename__ = "school_programs"

    school_id: Mapped[int] = mapped_column(ForeignKey("schools.id", ondelete="CASCADE"), primary_key=True)
    cip4: Mapped[str] = mapped_column(ForeignKey("programs.cip4"), primary_key=True)
    earnings: Mapped[int | None]  # median, four years after completion
    debt: Mapped[int | None]


class Program(Base):
    __tablename__ = "programs"

    cip4: Mapped[str] = mapped_column(String(4), primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    earnings_national: Mapped[int | None]
