# Agent instructions

[CLAUDE.md](CLAUDE.md) holds the commands, hard rules, and conventions for every coding agent. Follow it.

Also:

- Python `>=3.12,<3.13`. If `pydantic-core`, `maturin`, or `link.exe` errors appear on Windows, recreate
  the venv with Python 3.12 and reinstall from wheels. Do not add Rust or Visual Studio requirements.
- Do not invent college facts, data freshness, performance numbers, users, or deployment status.
- Do not present the product as admissions advice, financial advice, or a promise about outcomes.
- Keep documentation in the same change as the thing it describes.
