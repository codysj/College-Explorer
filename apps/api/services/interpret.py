"""Turn a typed phrase into ordinary filters, and say how each word was read (docs/decisions.md D6).

A phrase is read by a fixed list of rules, most specific first. A rule that matches consumes its
words, so "small town" is a setting and never also a size. Words no rule wants become a name
search if some college or city matches them, and are otherwise reported as not used.
"""

import re
from collections.abc import Callable, Iterable
from functools import lru_cache
from typing import Any

from schemas.search import InterpretedProfile, InterpretedTerm, InterpretResponse, SearchFilters, SortKey
from services.corpus import STATE_NAMES, ByIdentity, Corpus, normalize, spellings
from services.personal import EVERYONES_REACH_RATE, LIKELY_RATE, REACH_RATE
from services.ranking import money
from services.search import city_center, matches_name

# Labels for words that did not become a filter all start with this, so the UI can set them apart.
NOT_USED = "Not used"

MAX_NAME = 100  # SearchFilters.name
NEAR_HOME_MILES = 100
NEAR_CITY_MILES = 25

STATES = {name.lower(): code for code, name in STATE_NAMES.items()} | {
    "washington dc": "DC", "washington d.c.": "DC", "washington, d.c.": "DC", "d.c.": "DC", "district of columbia": "DC",
}
STATE_WORDS = {normalize(name) for name in STATES}
CODES = set(STATE_NAMES)
# Codes that are also everyday words. Lower-case, the first group counts only after "in"
# ("nursing in pa"), and the second never does.
CODE_WORDS_AFTER_IN = {"ok", "hi", "oh", "ma", "pa", "de", "al", "id", "co", "mo", "md", "ms", "ct"}
CODE_WORDS_NEVER = {"in", "or", "me", "la"}

REGIONS = {
    "midwest": "Midwest", "midwestern": "Midwest", "northeast": "Northeast", "northeastern": "Northeast",
    "southeast": "Southeast", "southeastern": "Southeast", "southwest": "Southwest", "southwestern": "Southwest",
    "mountain west": "Mountain", "mountain states": "Mountain", "rocky mountains": "Mountain", "rockies": "Mountain",
}
# Everyday regions that do not match a federal one, spelled out as states: (label, states).
_SOUTH = ("In the South", "AL AR DC DE FL GA KY LA MD MS NC OK SC TN TX VA WV")
_WEST = ("In the West", "AK AZ CA CO HI ID MT NM NV OR UT WA WY")
_MID_ATLANTIC = ("In the Mid-Atlantic", "DC DE MD NJ NY PA")
AREAS = {
    "new england": ("In New England", "CT ME MA NH RI VT"),
    "west coast": ("On the West Coast", "CA OR WA"),
    "east coast": ("On the East Coast", "CT DC DE FL GA MA MD ME NC NH NJ NY PA RI SC VA"),
    "pacific northwest": ("In the Pacific Northwest", "OR WA"),
    "mid-atlantic": _MID_ATLANTIC, "mid atlantic": _MID_ATLANTIC,
    "deep south": ("In the Deep South", "AL GA LA MS SC"),
    "south": _SOUTH, "southern": _SOUTH, "west": _WEST, "western": _WEST,
}
CITY_ALIASES = {
    "nyc": "new york", "new york city": "new york", "la": "los angeles", "sf": "san francisco",
    "bay area": "san francisco", "philly": "philadelphia", "southern california": "los angeles",
    "socal": "los angeles", "northern california": "san francisco", "norcal": "san francisco",
}
WIDE_AREAS = {"bay area": 50, "southern california": 130, "socal": 130, "northern california": 130, "norcal": 130}

IVY_LEAGUE = [217156, 190150, 190415, 182670, 166027, 215062, 186131, 130794]

SIZE_LABELS = {
    "small": "Small, under 3,000 undergraduates", "medium": "Medium, 3,000 to 9,999 undergraduates",
    "large": "Large, 10,000 or more undergraduates",
}

# Words that carry no filter of their own, so leaving them unread is not worth reporting.
FILLER = set(
    "a an the and or in at of for with near to from on by around within college colleges school schools "
    "university universities campus campuses program programs degree degrees major majors majoring bachelor "
    "bachelors study studying student students that have has offer offers offering good best top great nice i "
    "im want wants looking look me my is are be which where what who can get into please find show some any "
    "cost costs costing tuition price area state states city town year years per options option undergrad rate rates "
    "not too really very lots lot it its affiliation affiliated but except all anywhere anything".split()
)

# Possessive (*+, ?+), so a number is read whole or not at all: "25%" must never be tried as "2".
NUMBER = r"\$?\s*(\d[\d,]*+(?:\.\d+)?+)\s*(k\b|thousand\b)?+"
INCOME_TOPS = (("0-30k", 30_000), ("30-48k", 48_000), ("48-75k", 75_000), ("75-110k", 110_000))
PERIODS = {"semester": 2, "term": 2, "month": 12}
PER = r"(?:\s*(?:dollars|bucks))?+(?:\s*(?:a|per|/|each)\s*(year|yr|semester|term|month)\b)?+"
AT_MOST = r"(?:under|below|less than|cheaper than|no more than|up to|at most|max(?:imum)?(?: of)?|budget(?: of| is)?|<=?)"
AT_LEAST = r"(?:over|above|at least|more than|higher than|greater than|better than|of at least|>=?)"
NOT_MONEY = (
    r"(?!\s*(?:%|percent|miles?\b|mi\b|hours?\b|hrs?\b|min(?:ute)?s?\b|years\b|students|undergrads|undergraduates|people|kids|gpa|sat|act))"
)

CLASS_SIZE = "class size is something you can ask for in your profile"
GRADUATION = r"(?:graduation|grad|completion)(?:\s+rates?)?"
ADMISSION = r"(?:admissions?|acceptance|admits?|admittance|accepts?)(?:\s+rates?)?"

NOT_AGAINST = f"{NOT_USED}: we can filter for something, but not against it"


class Reading:
    """The phrase as it is worked through. Consumed characters become NULs, keeping positions."""

    def __init__(self, corpus: Corpus, query: str) -> None:
        self.corpus = corpus
        self.query = query
        # Lowercase one character at a time: "İ".lower() is two characters and would shift every span.
        self.text = "".join(ch.lower() if len(ch.lower()) == 1 else ch for ch in query).replace("’", "'")
        self.filters: dict[str, Any] = {}
        self.sort: SortKey | None = None
        self.profile = InterpretedProfile()
        self.places: list[tuple[str, Any]] = []
        self.terms: list[tuple[int, InterpretedTerm]] = []

    def take(self, start: int, end: int, label: str) -> None:
        self.terms.append((start, InterpretedTerm(text=self.query[start:end].strip(" ,.;"), label=label)))
        self.text = self.text[:start] + "\0" * (end - start) + self.text[end:]

    def each(self, pattern: str, read: Callable[[re.Match[str]], str | None]) -> None:
        """Apply a rule everywhere it matches. A reader returning None declines the match."""
        position = 0
        while match := compiled(pattern).search(self.text, position):
            label = read(match)
            if label is not None:
                self.take(match.start(), match.end(), label)
            position = max(match.end(), match.start() + 1)

    def put(self, key: str, value: Any, label: str) -> Callable[[re.Match[str]], str]:
        """A reader that sets one filter."""
        def read(match: re.Match[str]) -> str:
            self.filters[key] = value
            return label
        return read

    def name(self, start: int, end: int, label: str) -> None:
        self.filters["name"] = self.query[start:end][:MAX_NAME]
        self.take(start, end, label.format(self.query[start:end]))

    def add(self, key: str, value: Any) -> None:
        values = self.filters.setdefault(key, [])
        if value not in values:
            values.append(value)


@lru_cache(maxsize=256)
def compiled(pattern: str) -> re.Pattern[str]:
    return re.compile(pattern)


def words(*options: str) -> str:
    return r"(?<![\w-])(?:" + "|".join(options) + r")(?![\w-])"


def interpret(corpus: Corpus, query: str) -> InterpretResponse:
    r = Reading(corpus, query)
    read_negations(r)  # First, or every later rule reads "not in Texas" as Texas.
    read_school_names(r)
    read_numbers(r)
    read_liberal_arts(r)
    read_majors(r)  # Before the phrases, or "urban planning" is a city and "religious studies" a church.
    read_phrases(r)
    read_places(r)
    read_simple_words(r)
    read_leftovers(r)
    settle_places(r)
    return InterpretResponse(
        query=query,
        filters=SearchFilters(**r.filters),
        sort=r.sort,
        profile=r.profile,
        terms=[term for _, term in sorted(r.terms, key=lambda item: item[0])],
    )


# Negations

# "Not" in front of these has a filter that means the same, or a rule of its own further down.
_TOO = r"(?:(?:too|very|so|that|super|really|highly|extremely) )*"
NEGATOR = re.compile(
    r"(?<![\w-])(?:(?P<strong>any(?:where|thing|one|place) but|(?:any(?:where|thing|one|place) )?except(?: for)?|excluding|outside(?: of)?|other than|avoid(?:ing)?"
    r"|not(?! (?:sure|requir))|isn't|aren't|don't want)|no|non|without)(?=[\s-])"
)
SMALL_WORDS = set("a an the any all in near around at to of for from is too very so that on by".split())
DIRECTIONS = {"northern", "southern", "eastern", "western", "central", "upstate"}
CONNECTORS = {",", "or", "nor", "and"}
STOPS = CONNECTORS | set("but with under below less over above within in near that has have".split())
NEGATABLE = (
    "religious christian catholic jesuit lutheran baptist methodist presbyterian jewish mormon quaker adventist lds public private "
    "small smaller tiny medium large big bigger huge rural urban suburban suburbs suburb city cities town towns hbcu hbcus tribal "
    "womens girls ivies elite online selective competitive"
).split() + [
    "big city", "big cities", "large city", "major city", "small town", "small towns", "college town", "historically black",
    "hispanic serving", "all womens", "all girls", "ivy league", "liberal arts", "test optional", "state school", "state schools",
]


@lru_cache(maxsize=4)
def negatable(corpus: ByIdentity) -> dict[str, str]:
    """Everything a "not" can apply to, normalized -> what sort of thing it is."""
    phrases, acronyms = name_index(corpus)
    places = (
        *STATES, *(code.lower() for code in CODES if code.lower() not in CODE_WORDS_NEVER), *AREAS, *REGIONS, *CITY_ALIASES,
        *(school.search_city for school in corpus.value.schools),
    )
    return (
        dict.fromkeys((normalize(phrase) for phrase in major_pattern(corpus)[1]), "thing")
        | dict.fromkeys(NEGATABLE, "thing")
        | dict.fromkeys((normalize(place) for place in places), "place")
        | dict.fromkeys(phrases | acronyms, "school")
    )


def read_negations(r: Reading) -> None:
    """There is no filter against anything, so what follows a "not" is set aside rather than read as its opposite."""
    r.each(words(rf"(?:not|less|non)[- ]{_TOO}(?:selective|competitive|(?:hard|difficult|tough) to get in(?:to)?)"),
           r.put("min_admission_rate", LIKELY_RATE, f"Admits at least {LIKELY_RATE:.0%}"))
    r.each(words(r"(?:sat|act|tests?(?: scores?)?)(?: (?:or|and) act)?(?: scores?)? (?:(?:is |are )?not|isn't|aren't) (?:required|needed)"),
           r.put("test_optional", True, "Does not require test scores"))
    cheap = cheap_price(r.corpus)
    r.each(words(rf"not {_TOO}(?:expensive|pricey)"),
           r.put("max_cost", cheap, f"Under {money(cheap)} a year, the cheapest third of colleges"))
    r.each(words(rf"not {_TOO}far(?: from (?:me|here|(?:my )?home)|(?! from))"),
           r.put("max_distance_miles", NEAR_HOME_MILES, f"Within {NEAR_HOME_MILES} miles of home"))
    # "Not too far from Boston" is a radius, and the city rules know how to read one.
    r.text = re.sub(rf"(?<![\w-])not {_TOO}far from(?![\w-])", lambda m: "near".ljust(len(m.group())), r.text)

    position = 0
    while match := NEGATOR.search(r.text, position):
        position = _end_of_negated(r, match)
        if position is None:
            position = match.end()
        else:
            r.take(match.start(), position, NOT_AGAINST)


def _end_of_negated(r: Reading, negator: re.Match[str]) -> int | None:
    rest = re.match(r"[^\0;:!?()]*", r.text[negator.end() :]).group()
    tokens = [(m.group(), negator.end() + m.end()) for m in re.finditer(r",|[\w&'.-]*[\w']", rest)]
    known = negatable(ByIdentity(r.corpus))

    def thing_at(first: int) -> tuple[int, str] | None:
        """The longest thing starting here, as (index after it, sort)."""
        for last in range(min(len(tokens), first + 7), first, -1):
            if sort := known.get(" ".join(normalize(word) for word, _ in tokens[first:last])):
                return last, sort
        return None

    # "Texas, Oklahoma, or Arkansas": the "not" carries over to more of the same sort.
    end = sort = None
    index = 0
    while True:
        while index < len(tokens) and tokens[index][0] in SMALL_WORDS:
            index += 1
        if index < len(tokens) and tokens[index][0] in DIRECTIONS and (after := thing_at(index + 1)) and after[1] == "place":
            index += 1
        found = thing_at(index)
        if found is None or sort not in (None, found[1]):
            break
        index, sort = found
        end = tokens[index - 1][1]
        carries = CONNECTORS if sort == "place" else {"or", "nor"}
        if index >= len(tokens) or tokens[index][0] not in carries:
            break
        while index < len(tokens) and tokens[index][0] in CONNECTORS:
            index += 1
    if end is not None or not negator.group("strong"):
        return end

    # Not something we know. Set aside the whole clause, since any word of it would be read the wrong way round.
    while index < len(tokens) and tokens[index][0] not in STOPS:
        end = tokens[index][1]
        index += 1
    return end


# Names


@lru_cache(maxsize=4)
def name_index(corpus: ByIdentity) -> tuple[set[str], set[str]]:
    """(names and nicknames of two or more words, single-word acronyms such as UCLA)."""
    phrases, acronyms = set(), set()
    for school in corpus.value.schools:
        for original in (school.name, *school.nicknames):
            name = normalize(original)
            if " " in name:
                phrases.add(name)
            elif original.replace(".", "").isupper() and len(name) >= 3 and name not in FILLER:
                acronyms.add(name)
    return phrases, acronyms


def read_school_names(r: Reading) -> None:
    phrases, acronyms = name_index(ByIdentity(r.corpus))
    tokens = [(m.start(), m.end(), normalize(m.group())) for m in re.finditer(r"[\w&'.]+", r.text)]
    for length in range(len(tokens), 0, -1):
        for first in range(len(tokens) - length + 1):
            chosen = tokens[first : first + length]
            name = " ".join(t for *_, t in chosen if t)
            start, end = chosen[0][0], chosen[-1][1]
            found = (
                name in phrases or name in acronyms
                # Cut short while typing: "nursing at penn st".
                or (name.endswith(" saint") and f"{name.removesuffix('saint')}state" in phrases)
                or (length == len(tokens) and _begins_a_name(r, r.text))
                # "University of Michigan" names a college; "Michigan" alone names a state.
                or (length >= 3 and re.match(r"(?:the )?university of ", name) and _begins_a_name(r, r.text[start:end]))
            )
            if found and name not in STATE_WORDS:
                r.name(start, end, "Named “{}”")
                return


def _begins_a_name(r: Reading, text: str) -> bool:
    """Whether the words start some college's name, and do not mean something else on their own."""
    plain, name = _plain(text), normalize(text)
    # One word is only a name when it is the whole name or nickname: "stanford", not "north".
    if " " not in name and (name in FILLER or not any(name in school.search_names for school in r.corpus.schools)):
        return False
    if plain in AREAS or plain in REGIONS or plain in CITY_ALIASES or plain in major_pattern(ByIdentity(r.corpus))[1]:
        return False
    return any(
        name.removeprefix("the ").startswith(spelling.removeprefix("the "))
        for spelling in spellings(text) for school in r.corpus.schools for name in school.search_names
    )


# Numbers


def yearly(match: re.Match[str]) -> float:
    """Dollars a year, from a match ending in NUMBER and PER."""
    number, thousands, period = match.groups()[-3:]
    amount = float(number.replace(",", ""))
    if thousands or ("$" not in match.group() and amount <= 100):
        amount *= 1000  # "under 20k", and "under 20", which nobody means literally
    return amount * PERIODS.get(period, 1)


def read_numbers(r: Reading) -> None:
    def cost(match: re.Match[str]) -> str | None:
        amount = yearly(match)
        if not 1000 <= amount <= 200_000:
            return None
        r.filters["max_cost"] = round(amount)
        return f"Under {money(amount)} a year"

    def miles(match: re.Match[str]) -> str | None:
        distance = max(1, min(int(match.group(1).replace(",", "")), 6000))
        city = match.group(2)
        if city:
            return near_city(r, city, distance)
        r.filters["max_distance_miles"] = distance
        return f"Within {distance:,} miles of home"

    def students(match: re.Match[str]) -> str | None:
        size = "small" if float(match.group(1).replace(",", "")) <= (6 if match.group(2) else 6000) else "medium"
        r.add("sizes", size)
        return SIZE_LABELS[size]

    def rate(key: str, label: str) -> Callable[[re.Match[str]], str | None]:
        def read(match: re.Match[str]) -> str | None:
            value = int(next(g for g in match.groups() if g))
            if value > 100:
                return None
            r.filters[key] = value / 100
            return label.format(value)
        return read

    r.each(rf"(?:within|under|less than|up to)\s*(\d[\d,]*)\s*(?:miles?|mi)\b(?:\s+(?:of|from)\s+(?:home|me|here|(?!\d)([a-z][a-z .]+?)(?=$|[,\0]|\s+(?:under|with|for|that))))?", miles)
    # Possessive, because "max of" also reads as "max" then "of": backtracking over a long run would take minutes.
    limit = rf"(?:(?:of|is|are|scores?|around|about|{AT_MOST}|{AT_LEAST})\s*)*+"

    def one_or_range(number: str) -> str:
        return rf"{limit}(?:between\s+{number}\s*and\s*)?{number}(?:\s*(?:-|to)\s*{number})?"

    def one_number(match: re.Match[str]) -> bool:
        """Said of the student, "1200 sat", and not a limit or a range, "sat under 1200"."""
        return len(re.findall(r"\d[\d.,]*", match.group())) == 1 and not re.search(rf"{AT_MOST}|{AT_LEAST}", match.group())

    def score(match: re.Match[str]) -> str:
        test, number = re.search("sat|act|gpa", match.group()).group(), re.search(r"\d[\d.,]*", match.group()).group().replace(",", "")
        low, high = {"sat": (400, 1600), "act": (1, 36)}.get(test, (1, 0))
        if one_number(match) and number.isdigit() and low <= int(number) <= high:
            setattr(r.profile, test, int(number))
        return f"{NOT_USED}: grades and scores belong in your profile"

    def income(match: re.Match[str]) -> str:
        if one_number(match):
            amount = yearly(re.search(NUMBER + PER, match.group()))
            r.profile.income = next((bracket for bracket, top in INCOME_TOPS if amount <= top), "110k+")
        return f"{NOT_USED}: your family's income belongs in your profile"

    percent_tail = r"\s*(\d{1,3})\s*(?:%|percent)?(?:\s*(?:\+|or (?:more|higher|better|above)))?"
    r.each(rf"{GRADUATION}\s*(?:is\s+)?{AT_MOST}{percent_tail}|{AT_MOST}{percent_tail}\s*{GRADUATION}",
           lambda m: f"{NOT_USED}: we can set a lowest graduation rate, not a highest")
    r.each(rf"{GRADUATION}\s*(?:is\s+)?{AT_LEAST}{percent_tail}|{AT_LEAST}?{percent_tail}\s*{GRADUATION}",
           rate("min_graduation_rate", "At least {}% graduate"))
    r.each(rf"{ADMISSION}\s*(?:is\s+)?{AT_LEAST}{percent_tail}|{AT_LEAST}{percent_tail}\s*{ADMISSION}",
           rate("min_admission_rate", "Admits at least {}%"))
    r.each(rf"{ADMISSION}\s*(?:is\s+)?{AT_MOST}{percent_tail}|{AT_MOST}{percent_tail}\s*{ADMISSION}",
           rate("max_admission_rate", "Admits at most {}%"))
    r.each(rf"\bclass(?:es)?(?: sizes?)?\s+{limit}\d+(?:\s*(?:students|people|kids))?", lambda m: f"{NOT_USED}: {CLASS_SIZE}")
    r.each(rf"{AT_LEAST}\s*{NUMBER}\s*(?:students|undergrads|undergraduates|people|kids)\b",
           lambda m: f"{NOT_USED}: choose small, medium, or large instead")
    r.each(rf"(?:under|below|less than|fewer than|up to)\s*(\d[\d,]*)\s*(k\b)?\s*(?:students|undergrads|undergraduates|people|kids)\b", students)
    # Numbers that are not a price come first, or "SAT under 1100" is a college for $1,100.
    a_score = r"\d[\d.,]*+(?!\s*k\b)"
    r.each(rf"\b(?:sat|act|gpa)\b[^\w\0]*{one_or_range(a_score)}"
           rf"|(?:{AT_MOST}\s*|{AT_LEAST}\s*)?\d[\d.,]*+\s*(?:on (?:the|my) )?(?:sat|act|gpa)\b", score)
    r.each(rf"\b(?:(?:family|household|parents'?|our|my)\s+)*incomes?\s*{one_or_range(NUMBER)}{PER}"
           rf"|\b(?:we|parents|family) (?:make|makes|earn|earns)\s+{one_or_range(NUMBER)}{PER}"
           rf"|(?:{AT_MOST}\s*|{AT_LEAST}\s*)?{NUMBER}\s+(?:(?:family|household)\s+)?income\b", income)
    r.each(rf"\b(?:earn(?:ings?|s)?|salar(?:y|ies)|mak(?:e|ing))\s+{one_or_range(NUMBER)}{PER}",
           lambda m: f"{NOT_USED}: we can sort by earnings, but not set a lowest")
    r.each(rf"{AT_LEAST}\s*{NUMBER}{NOT_MONEY}{PER}|{NUMBER}{NOT_MONEY}{PER}\s*(?:\+|or (?:more|higher|above)\b)",
           lambda m: f"{NOT_USED}: we can set a highest price, not a lowest")
    # "10k to 20k" is a budget of 20k. Both ends have to look like money: "20k and 4 year" is not a range.
    money_like = r"(?:\$\s*\d[\d,.]*+(?:\s*k\b)?|\d[\d,.]*+\s*(?:k|thousand)\b)"
    r.each(rf"(?:between\s+)?{money_like}\s*(?:-|to|and)\s*(?={money_like}){NUMBER}{NOT_MONEY}{PER}", cost)
    r.each(rf"{AT_MOST}\s*{NUMBER}{NOT_MONEY}{PER}", cost)
    r.each(rf"(?=\$){NUMBER}{NOT_MONEY}{PER}(?:\s+budget)?", cost)
    r.each(rf"(?<![\w.])(\d{{1,3}}+)\s*(k\b){NOT_MONEY}{PER}(?:\s+budget)?", cost)


# Fixed phrases


def read_liberal_arts(r: Reading) -> None:
    """Almost always a kind of college. It is the major only when someone says major or degree."""
    def read(match: re.Match[str]) -> str | None:
        if match.group("study") or match.group("degree"):
            return None
        r.add("sizes", "small")
        r.add("controls", "private")
        return "Small private colleges, the closest match to “liberal arts college”"

    r.each(words(
        r"(?P<study>(?:major(?:ing)?|degrees?|bachelor'?s?) in |study(?:ing)? )?(?:small |private )*"
        r"(?:liberal arts(?: and sciences)?(?P<degree> (?:degrees?|majors?|programs?))?(?: (?:colleges?|schools?|universit(?:y|ies)))?|slacs?|lacs?)"
    ), read)


def read_phrases(r: Reading) -> None:
    put = r.put

    def include(key: str, value: Any, label: str) -> Callable[[re.Match[str]], str]:
        def read(match: re.Match[str]) -> str:
            r.add(key, value)
            return label
        return read

    def order(key: SortKey, label: str) -> Callable[[re.Match[str]], str]:
        def read(match: re.Match[str]) -> str:
            r.sort = key
            return label
        return read

    def ivy(match: re.Match[str]) -> str:
        r.filters["school_ids"] = IVY_LEAGUE
        return "The eight Ivy League colleges"

    def unusable(reason: str) -> Callable[[re.Match[str]], str]:
        return lambda match: f"{NOT_USED}: {reason}"

    r.each(words("in[- ]state(?: tuition)?"), unusable("your costs already count your home state"))
    r.each(words("undecided(?: majors?)?", "undeclared", "not sure(?: yet)?"), unusable("with no major chosen, every college counts"))
    r.each(words("small(?:er)? class(?:es| sizes?)?", "low student[- ](?:to[- ])?(?:faculty|teacher) ratio"),
           unusable(CLASS_SIZE))
    r.each(words(r"(?:ncaa )?(?:division|div|d)[- ]?(?:iii|ii|i|1|2|3|one|two|three)(?: (?:sports|athletics))?", "ncaa"),
           unusable("we cannot filter by athletics division"))

    # Orders come before the filters whose words they contain.
    r.each(words(r"(?:best|highest|top|most|high|good|great) (?:earnings?|salar(?:y|ies)|pay(?:ing)?|paid|incomes?|money|roi)",
                 "highest[- ]earning", "(?:make|earn)s? the most(?: money)?", "best return on investment"),
           order("earnings", "Highest earnings first"))
    r.each(words("cheapest", "lowest(?: net)? (?:cost|price|tuition)", "least expensive", "most affordable"),
           order("cost", "Lowest cost first"))
    r.each(words(rf"(?:best|highest|top) {GRADUATION}"), order("graduation_rate", "Highest graduation rate first"))
    r.each(words("easiest to get in(?:to)?", rf"highest {ADMISSION}"), order("admission_rate", "Highest admission rate first"))
    r.each(words("closest(?: to (?:home|me))?", "nearest(?: to (?:home|me))?"), order("distance", "Closest to home first"))
    r.each(words("biggest", "largest"), order("size", "Largest first"))

    cheap = cheap_price(r.corpus)
    if "max_cost" not in r.filters:
        r.each(words("cheap", "affordable", "inexpensive", "low[- ](?:cost|price|tuition)"),
               put("max_cost", cheap, f"Under {money(cheap)} a year, the cheapest third of colleges"))
    r.each(words(rf"(?:high|good|strong|great) {GRADUATION}"),
           put("min_graduation_rate", 0.7, "At least 70% graduate"))
    r.each(words("easy to get in(?:to)?", "easier to get in(?:to)?", "easy admissions?",
                 rf"high {ADMISSION}", "safety(?: schools?)?", "safeties"),
           put("min_admission_rate", LIKELY_RATE, f"Admits at least {LIKELY_RATE:.0%}"))
    r.each(words("(?:highly|very|most|extremely|super) selective", "elite", "hard(?:est)? to get in(?:to)?", "most competitive"),
           put("max_admission_rate", EVERYONES_REACH_RATE, f"Admits at most {EVERYONES_REACH_RATE:.0%}"))
    r.each(words("selective", "competitive"),
           put("max_admission_rate", REACH_RATE, f"Admits at most {REACH_RATE:.0%}"))
    r.each(words("open admissions?", "open enrollment"), put("min_admission_rate", 1.0, "Open admission"))

    r.each(words("test[- ](?:optional|blind|free)", r"(?:no|without|don'?t need|not require)(?: (?:the|an))? (?:sat|act|test)(?: scores?)?(?: or act)?(?: (?:required|needed))?"),
           put("test_optional", True, "Does not require test scores"))

    r.each(words("ivy league", "ivies", "ivys?"), ivy)
    r.each(words("hbcus?", r"historically black(?: (?:colleges?|universit(?:y|ies)|schools?))?(?: (?:and|or) universit(?:y|ies))?"),
           include("focus", "hbcu", "Historically Black college or university"))
    r.each(words("hispanic[- ]serving(?: institutions?)?", "hsis?"),
           include("focus", "hispanic_serving", "At least 25% Hispanic undergraduates"))
    r.each(words("tribal"), include("focus", "tribal", "Tribal college"))
    r.each(words("(?:all[- ])?wom[ae]n'?s?", "all[- ]girls?", "girls"), include("focus", "womens", "Women’s college"))
    r.each(words("christian", "catholic", "jesuit", "lutheran", "baptist", "methodist", "presbyterian", "jewish", "mormon", "lds",
                 "quaker", "adventist", "religious", "faith[- ]based"),
           include("focus", "religious", "Religiously affiliated, any denomination"))

    r.each(words("(?:small|college) towns?", "in (?:a )?towns?", "towns?"), include("settings", "town", "In a town"))
    r.each(words("rural(?: areas?)?", "in the country", "countryside", "middle of nowhere"),
           include("settings", "rural", "In a rural area"))
    r.each(words("suburban", "in the suburbs", "suburbs?"), include("settings", "suburb", "In a suburb"))
    r.each(words("(?:in )?(?:a |the )?(?:big|major|large) cit(?:y|ies)", "in (?:a |the )?city", "urban"),
           include("settings", "city", "In a city"))
    r.each(words("near (?:me|here|(?:my )?home)", "close(?:r)? to (?:my )?home", "nearby", "close by", "around me"),
           put("max_distance_miles", NEAR_HOME_MILES, f"Within {NEAR_HOME_MILES} miles of home"))


def read_simple_words(r: Reading) -> None:
    """Single words that would misfire if read before majors and places."""
    for size, pattern in (
        ("small", "small|smaller|tiny"), ("medium", "medium(?:[- ]sized?)?|mid[- ]?sized?"), ("large", "large|big|bigger|huge"),
    ):
        r.each(words(pattern), lambda m, size=size: r.add("sizes", size) or SIZE_LABELS[size])
    r.each(words("public", "state (?:school|college|universit)(?:s|y|ies)?"), lambda m: r.add("controls", "public") or "Public")
    r.each(words("private"), lambda m: r.add("controls", "private") or "Private, nonprofit")


@lru_cache(maxsize=4)
def _cheap(prices: tuple[int, ...]) -> int:
    return round(prices[len(prices) // 3] / 1000) * 1000


def cheap_price(corpus: Corpus) -> int:
    """What a third of colleges come in under, so "cheap" moves with prices instead of going stale."""
    return _cheap(corpus.prices["average"])


# Majors


@lru_cache(maxsize=4)
def major_pattern(corpus: ByIdentity) -> tuple[re.Pattern[str], dict[str, str]]:
    slugs: dict[str, str] = {}
    for major in corpus.value.majors.values():
        for phrase in (major.label, *major.synonyms):
            slugs.setdefault(_plain(phrase), major.slug)
    # Longest first, so "computer engineering" is not read as "engineering".
    options = sorted(slugs, key=len, reverse=True)
    body = "|".join(re.escape(option).replace(r"\ ", r"[\s-]+").replace(r"\-", r"[\s-]+") for option in options)
    return re.compile(rf"(?<![\w-])({body})(?:-(?:focused|oriented|heavy))?(?![\w-])"), slugs


def _plain(text: str) -> str:
    return re.sub(r"[\s-]+", " ", text.lower().replace("’", "'")).strip()


def read_majors(r: Reading) -> None:
    pattern, slugs = major_pattern(ByIdentity(r.corpus))

    def read(match: re.Match[str]) -> str | None:
        if match.group() == "it" and r.query.strip().lower() != "it":
            if r.query.isupper() or r.query[match.start() : match.end()] != "IT":
                return None
        slug = slugs[_plain(match.group(1))]
        label = r.corpus.majors[slug].label
        current = r.filters.setdefault("major", slug)
        if current != slug:
            return f"{NOT_USED}: one major at a time"
        return f"Offers {label}"

    r.each(pattern.pattern, read)


# Places


def longest(table: Iterable[str]) -> str:
    """Alternatives for a pattern, longest first, so "west virginia" is tried before "virginia"."""
    return "|".join(re.escape(k).replace(r"\ ", r"\s+") for k in sorted(table, key=len, reverse=True))


def read_places(r: Reading) -> None:
    read_cities(r)

    def area(match: re.Match[str]) -> str:
        label, states = AREAS[match.group(1)]
        r.places.append(("states", states.split()))
        return label

    def region(match: re.Match[str]) -> str:
        r.places.append(("region", REGIONS[match.group(1)]))
        return f"In the {REGIONS[match.group(1)]}"

    def state(match: re.Match[str]) -> str:
        code = STATES[re.sub(r"\s+", " ", match.group(1))]
        r.places.append(("states", [code]))
        part = re.match(r"(?:in )?(?:\w+ern|central|upstate) ", match.group())
        return f"In {STATE_NAMES[code]}" + (", the whole state" if part else "")

    # States first, or "West Virginia" is the West plus Virginia. "Kansas City" is a city.
    r.each(rf"(?<![\w-])(?:in )?(?:(?:northern|southern|eastern|western|central|upstate) )?({longest(STATES)})(?![\w-]|\s+(?:city|beach)\b)", state)
    r.each(rf"(?<![\w-])(?:in |on )?(?:the )?({longest(AREAS)})(?![\w-])", area)
    r.each(rf"(?<![\w-])(?:in )?(?:the )?({longest(REGIONS)})(?![\w-])", region)

    shouting = r.query.isupper()

    def code(match: re.Match[str]) -> str | None:
        typed = r.query[match.start(1) : match.end(1)]
        after_in = match.group().startswith("in ")
        if typed.isupper() and not shouting:
            pass
        elif match.group(1) in CODE_WORDS_NEVER or (match.group(1) in CODE_WORDS_AFTER_IN and not after_in):
            return None
        r.places.append(("states", [match.group(1).upper()]))
        return f"In {STATE_NAMES[match.group(1).upper()]}"

    codes = "|".join(sorted(c.lower() for c in CODES))
    r.each(rf"(?<![\w'-])(?:in\s+)?({codes})(?![\w'-])", code)


def read_cities(r: Reading) -> None:
    """"in Boston" and "near Boston" are both a radius, since many of a city's colleges sit just outside it.

    Read before states, because "near New York" means the city.
    """
    aliases = "|".join(sorted(CITY_ALIASES, key=len, reverse=True))
    r.each(words(f"(?:(?:in|near|around) )?(?:the )?({aliases})(?: area)?"), lambda m: near_city(r, m.group(1)))

    cities: dict[str, set[str]] = {}
    for school in r.corpus.schools:
        cities.setdefault(school.search_city, set()).add(school.state)
    for match in list(re.finditer(r"(?<!\w)(in|near|around|close to)\s+(?=[a-z])", r.text)):
        following = list(re.finditer(r"[a-z.']+", r.text[match.end() :].split("\0")[0]))[:4]
        for count in range(len(following), 0, -1):
            end = match.end() + following[count - 1].end()
            typed = r.text[match.end() : end]
            states = cities.get(normalize(typed))
            if not states or (match.group(1) == "in" and typed in STATES):
                continue
            # "near Springfield, Ohio" says which Springfield.
            place = re.match(rf"[,\s]+({longest(STATES)}|[a-z]{{2}})(?![\w-])", r.text[end:])
            state = STATES.get(place.group(1), place.group(1).upper()) if place else None
            if state in states:
                end += place.end()
            else:
                state = None
            if label := near_city(r, typed, state=state):
                r.take(match.start(), end, label)
            break


def near_city(r: Reading, typed: str, miles: int | None = None, state: str | None = None) -> str | None:
    typed = re.sub(r"\s+", " ", typed).strip(" .,")
    name = CITY_ALIASES.get(typed, typed)
    found = city_center(r.corpus, f"{name}, {state}" if state else name)
    if found is None:
        return None
    if "near" in r.filters:
        return f"{NOT_USED}: one city at a time"
    r.filters["near"] = found[0]
    r.filters["near_miles"] = min(miles or WIDE_AREAS.get(typed, NEAR_CITY_MILES), 500)
    return f"Within {r.filters['near_miles']} miles of {found[0]}"


def settle_places(r: Reading) -> None:
    """"Ohio or the Midwest" lists places, so mixed states and regions join into one list of states."""
    if not r.places:
        return
    if all(kind == "region" for kind, _ in r.places):
        r.filters["regions"] = list(dict.fromkeys(value for _, value in r.places))
        return
    by_region = {s.state: s.region for s in r.corpus.schools}
    states: list[str] = []
    for kind, value in r.places:
        states += value if kind == "states" else sorted(st for st, region in by_region.items() if region == value)
    r.filters["states"] = list(dict.fromkeys(states))


# Whatever is left


def read_leftovers(r: Reading) -> None:
    # Each try reads every school's names. A real phrase leaves one or two scraps, not a hundred.
    tries = 5
    for run in re.finditer(r"[^\0,;:!?()\"]+", r.text):
        tokens = [m for m in re.finditer(r"[\w&'.+-]+", run.group())]
        tokens = [m for m in tokens if normalize(m.group())]
        # "Kansas City" and "College Park" end or start with words that would be dropped as filler.
        whole = normalize(run.group())
        is_city = " " in whole and any(whole == school.search_city for school in r.corpus.schools)
        while not is_city and tokens and tokens[0].group().strip(".") in FILLER:
            tokens.pop(0)
        while not is_city and tokens and tokens[-1].group().strip(".") in FILLER:
            tokens.pop()
        if not tokens:
            continue
        start, end = run.start() + tokens[0].start(), run.start() + tokens[-1].end()
        text = normalize(r.text[start:end])
        tries -= 1
        if "name" not in r.filters and tries >= 0 and any(matches_name(school, text) for school in r.corpus.schools):
            r.name(start, end, "Name or city has “{}”")
        else:
            r.take(start, end, f"{NOT_USED}: we did not understand this")
