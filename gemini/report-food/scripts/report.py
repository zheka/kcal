#!/usr/bin/env python3
"""Check records from the report-food skill and compute the view to present.

Reads a JSON object {"foods": [...]} from a file (its path the only argument) or stdin.
Runs the food checks (docs/food-data.md), converts amounts to each food's basis_unit
and computes per-portion and meal totals. Prints three sections:

- CHECK: one line per problem, `error:`, `warning:` or `note:`, each with a hint
  after `→`; `none` if there is nothing.
- SUMMARY: the text to present.
- SHARE: the input, unchanged but minified to one line (key order and unknown keys kept).

On an error it prints only CHECK and exits non-zero.
"""

from __future__ import annotations

import json
import math
import os
import re
import sys
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

KJ_PER_KCAL = 4.184
SALT_PER_SODIUM = 2.5
ALCOHOL_G_PER_ML = 0.789
SALT_LIMIT = 5.0
TOLERANCE_SHARE = 0.1
TOLERANCE_KCAL = 15.0
STORED_DECIMALS = 3
THOUSANDTHS = 1000

VALID_SOURCES = {"label", "open_food_facts", "restaurant", "reference", "estimate"}
VALID_REFERENCES = {"bls", "ciqual", "cofid", "usda", "cnf", "mext", "afcd"}
NUTRITION_KEYS = (
    "calories_kcal",
    "energy_kj",
    "protein_g",
    "fat_g",
    "carbs_g",
    "carbs_and_fiber_g",
    "fiber_g",
    "salt_g",
    "sodium_mg",
    "alcohol_g",
    "alcohol_vol",
)
BARCODE_RE = re.compile(r"^\d{8,14}$")
FENCE_RE = re.compile(r"```[a-z]*[^\S\n]*\n(.*?)```", re.IGNORECASE | re.DOTALL)

# (key, label, unit)
TOTAL_NUTRIENTS = (
    ("kcal", "kcal", "kcal"),
    ("protein_g", "protein", "g"),
    ("fat_g", "fat", "g"),
    ("carbs_g", "carbs", "g"),
    ("fiber_g", "fiber", "g"),
    ("salt_g", "salt", "g"),
    ("alcohol_g", "alcohol", "g"),
    ("water_ml", "water", "ml"),
)


def round_stored(value: float | Decimal, decimals: int = STORED_DECIMALS) -> float:
    """Round half-up in decimal notation, turning -0 into 0 (matches src/core/decimal.ts)."""
    q = Decimal(10) ** -decimals
    dec = value if isinstance(value, Decimal) else Decimal(repr(value))
    rounded = float(dec.quantize(q, rounding=ROUND_HALF_UP))
    return 0.0 if rounded == 0 else rounded


def scale_per100(value: float | None, basis: float) -> float | None:
    """Scale a per-basis value to per 100 in exact Decimal arithmetic, then round."""
    if value is None:
        return None
    scaled = Decimal(repr(value)) * Decimal(100) / Decimal(repr(basis))
    return round_stored(scaled)


def thousandths(value: float) -> int:
    """Integer thousandths for exact portion scaling (matches src/core/decimal.ts)."""
    return round(value * THOUSANDTHS)


def fmt_num(value: float, decimals: int = 1) -> str:
    """Format a number cleanly without trailing zeros."""
    rounded = round_stored(value, decimals)
    if rounded == int(rounded):
        return str(int(rounded))
    return f"{rounded:.{decimals}f}".rstrip("0").rstrip(".")


def clean_num(value: float) -> int | float:
    """Return int when whole, else float rounded to stored precision."""
    rounded = round_stored(value, STORED_DECIMALS)
    return int(rounded) if rounded == int(rounded) else rounded


def clean_text(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return re.sub(r"\s+", " ", value.strip())


def is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def agree(a: float, b: float) -> bool:
    return abs(a - b) <= max(TOLERANCE_SHARE * max(abs(a), abs(b)), TOLERANCE_KCAL)


def extract_json(raw: str) -> str:
    match = FENCE_RE.search(raw)
    return match.group(1) if match else raw


def display_name(record: dict[str, Any]) -> str:
    brand = clean_text(record.get("brand"))
    name = clean_text(record.get("name"))
    name_ru = clean_text(record.get("name_ru"))
    generic = clean_text(record.get("generic_name_ru")) if name else ""
    main = name or name_ru
    full = " ".join(part for part in (generic, main) if part)
    return f"{full} ({brand})" if brand and full else (full or "(unnamed)")


def process_food(record: Any, index: int) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []
    notes: list[str] = []

    if not isinstance(record, dict):
        return {"errors": [f"Food #{index}: record must be a JSON object → write each food as an object in 'foods'"], "warnings": [], "notes": []}

    label = display_name(record)
    prefix = f"Food #{index} ({label})"

    # Name validation
    has_name = bool(clean_text(record.get("name")))
    has_name_ru = bool(clean_text(record.get("name_ru")))
    if has_name and has_name_ru:
        errors.append(f"{prefix}: cannot have both 'name' and 'name_ru' → 'name' for a product's own name, else 'name_ru'")
    elif not has_name and not has_name_ru:
        errors.append(f"{prefix}: missing 'name' or 'name_ru' → 'name' for a product's own name, else 'name_ru'")

    if record.get("generic_name_ru") is not None:
        if not isinstance(record["generic_name_ru"], str) or not clean_text(record["generic_name_ru"]):
            errors.append(f"{prefix}: 'generic_name_ru' must be a non-empty string → the kind of food, one short lowercase Russian noun")
        elif not has_name:
            warnings.append(f"{prefix}: 'generic_name_ru' is only used with 'name' → remove it, or give the product's own name as 'name'")
    elif has_name:
        warnings.append(f"{prefix}: missing 'generic_name_ru' → add the kind of food, one short lowercase Russian noun")

    # Barcode validation
    if "barcode" in record and record["barcode"] is not None:
        barcode = record["barcode"]
        if not isinstance(barcode, str) or not BARCODE_RE.match(barcode.strip()):
            errors.append(f"{prefix}: 'barcode' must be a string of 8-14 digits → the digits as printed, in quotes; leave it out if not seen")

    # Source validation
    source = record.get("source")
    if source not in VALID_SOURCES:
        errors.append(f"{prefix}: 'source' must be one of {', '.join(sorted(VALID_SOURCES))} → anything else is 'estimate'")
    elif source == "reference":
        ref = record.get("reference")
        ref_id = record.get("reference_id")
        if ref not in VALID_REFERENCES:
            errors.append(f"{prefix}: 'reference' must be one of {', '.join(sorted(VALID_REFERENCES))} → another database is source 'estimate'")
        if not isinstance(ref_id, str) or not ref_id.strip():
            errors.append(f"{prefix}: 'reference_id' must be a non-empty string → the id of the entry you looked up, in quotes; without one it is source 'estimate'")
    if source in ("reference", "estimate"):
        if "calories_kcal" in record or "energy_kj" in record:
            errors.append(f"{prefix}: '{source}' must not include 'calories_kcal' or 'energy_kj' → leave them out; the script computes kcal")

    # Basis validation
    basis_amount = record.get("basis_amount")
    basis_unit = record.get("basis_unit")
    if not is_number(basis_amount) or basis_amount <= 0:
        errors.append(f"{prefix}: 'basis_amount' must be a positive number → the amount the values are for, usually 100")
    if basis_unit not in ("g", "ml"):
        errors.append(f"{prefix}: 'basis_unit' must be 'g' or 'ml' → as the source gives the values")

    # Nutrition values
    vals: dict[str, float] = {}
    for key in NUTRITION_KEYS:
        if key in record and record[key] is not None:
            val = record[key]
            if not is_number(val) or val < 0:
                errors.append(f"{prefix}: '{key}' must be a number >= 0 → a plain number; '< 0.5' or traces is 0; leave it out if unknown")
            else:
                vals[key] = float(val)

    if "carbs_g" in vals and "carbs_and_fiber_g" in vals:
        warnings.append(f"{prefix}: both 'carbs_g' and 'carbs_and_fiber_g' given; using 'carbs_g' → keep only the one the source gives")
    if "salt_g" in vals and "sodium_mg" in vals:
        warnings.append(f"{prefix}: both 'salt_g' and 'sodium_mg' given; using 'salt_g' → keep only the one the source gives")
    if "alcohol_g" in vals and "alcohol_vol" in vals:
        warnings.append(f"{prefix}: both 'alcohol_g' and 'alcohol_vol' given; using 'alcohol_g' → keep only the one the source gives")
    if "alcohol_vol" in vals and vals["alcohol_vol"] > 100:
        errors.append(f"{prefix}: 'alcohol_vol' cannot exceed 100 → % vol, e.g. 5 for beer")

    hydration = record.get("hydration")
    if hydration is not None and not isinstance(hydration, bool):
        errors.append(f"{prefix}: 'hydration' must be a boolean → true, or leave it out")

    # Units validation
    raw_units = record.get("units")
    unit_sizes: dict[str, float] = {}
    unit_sizes_ci: dict[str, float] = {}
    unit_labels: list[str] = []
    if raw_units is not None:
        if not isinstance(raw_units, list):
            errors.append(f"{prefix}: 'units' must be an array → a list of units, each with name_en and size")
        else:
            seen_names: set[str] = set()
            for u_idx, u in enumerate(raw_units, 1):
                if not isinstance(u, dict):
                    errors.append(f"{prefix}: unit #{u_idx} must be an object → an object with name_en and size")
                    continue
                size = u.get("size")
                if not is_number(size) or size <= 0:
                    errors.append(f"{prefix}: unit #{u_idx} 'size' must be a positive number → the size of one, in basis_unit")
                    continue
                u_name = clean_text(u.get("name_en"))
                if not u_name:
                    warnings.append(f"{prefix}: unit #{u_idx} is missing 'name_en' → add a singular English name, used by 'amount_unit'")
                else:
                    if u_name.lower() in seen_names:
                        warnings.append(f"{prefix}: duplicate unit '{u_name}' → keep one")
                    seen_names.add(u_name.lower())

                size_unit = u.get("size_unit")
                if size_unit is not None and size_unit not in ("g", "ml"):
                    errors.append(f"{prefix}: unit '{u_name or u_idx}' has invalid 'size_unit' → 'g' or 'ml', or leave it out when the size is in basis_unit")
                    continue

                size_in_basis = float(size)
                if size_unit is not None and basis_unit in ("g", "ml") and size_unit != basis_unit:
                    notes.append(
                        f"{prefix}: 1 {u_name or 'unit'} = {fmt_num(size_in_basis, 3)} {size_unit}, counted as {fmt_num(size_in_basis, 3)} {basis_unit} → fine for drinks; else give the size in {basis_unit}"
                    )

                if u_name:
                    unit_sizes[u_name] = size_in_basis
                    unit_sizes_ci[u_name.lower()] = size_in_basis
                unit_labels.append(f"{u_name or 'piece'} = {fmt_num(size_in_basis, 3)} {size_unit or basis_unit}")

    # Amount validation & conversion to basis_unit
    has_amount = "amount" in record and record["amount"] is not None
    has_amount_unit = "amount_unit" in record and record["amount_unit"] is not None
    total_amount: float | None = None
    eaten_unit_size: float | None = None
    eaten_count: float | None = None
    amount_label = ""

    if has_amount != has_amount_unit:
        errors.append(f"{prefix}: 'amount' and 'amount_unit' must both be provided or both omitted → give both, or neither when nothing shows how much was eaten")
    elif has_amount:
        amt = record["amount"]
        amt_unit = clean_text(record["amount_unit"])
        if not is_number(amt) or amt <= 0:
            errors.append(f"{prefix}: 'amount' must be a positive number → the count or the estimated g or ml")
        elif not amt_unit:
            errors.append(f"{prefix}: 'amount_unit' must be a non-empty string → g, ml or a unit's name_en")
        elif basis_unit in ("g", "ml"):
            if amt_unit == basis_unit:
                total_amount = float(amt)
                eaten_count = float(amt)
                eaten_unit_size = 1.0
                amount_label = f"{fmt_num(amt, 3)} {basis_unit}"
            elif amt_unit in unit_sizes:
                eaten_unit_size = unit_sizes[amt_unit]
                eaten_count = float(amt)
                total_amount = eaten_count * eaten_unit_size
                amount_label = f"{fmt_num(amt, 3)} × {amt_unit} ({fmt_num(total_amount, 3)} {basis_unit})"
            elif amt_unit.lower() in unit_sizes_ci:
                eaten_unit_size = unit_sizes_ci[amt_unit.lower()]
                eaten_count = float(amt)
                total_amount = eaten_count * eaten_unit_size
                amount_label = f"{fmt_num(amt, 3)} × {amt_unit} ({fmt_num(total_amount, 3)} {basis_unit})"
            elif amt_unit in ("g", "ml"):
                eaten_count = float(amt)
                eaten_unit_size = 1.0
                total_amount = float(amt)
                notes.append(f"{prefix}: {fmt_num(amt, 3)} {amt_unit} counted as {fmt_num(total_amount, 3)} {basis_unit} → fine for drinks; else give the amount in {basis_unit}")
                amount_label = f"{fmt_num(amt, 3)} {amt_unit} (~{fmt_num(total_amount, 3)} {basis_unit})"
            else:
                errors.append(f"{prefix}: 'amount_unit' ({amt_unit!r}) is not g, ml or a unit → use g, ml or one of: {', '.join(unit_sizes) or 'no units'}; or add the unit to 'units'")

    if errors:
        return {"errors": errors, "warnings": warnings, "notes": notes}

    # Convert nutrition values to standard per-basis, then per-100.
    protein = vals.get("protein_g")
    fat = vals.get("fat_g")
    fiber = vals.get("fiber_g")
    carbs: float | None = None
    if "carbs_g" in vals:
        carbs = vals["carbs_g"]
    elif "carbs_and_fiber_g" in vals:
        carbs = vals["carbs_and_fiber_g"] - (fiber or 0.0)
        if carbs < 0:
            errors.append(f"{prefix}: fiber_g ({fiber}) exceeds carbs_and_fiber_g ({vals['carbs_and_fiber_g']}) → check which carbs the source gives: without fiber is 'carbs_g'")

    salt: float | None = None
    if "salt_g" in vals:
        salt = vals["salt_g"]
    elif "sodium_mg" in vals:
        salt = vals["sodium_mg"] * SALT_PER_SODIUM / 1000.0

    alcohol: float | None = None
    if "alcohol_g" in vals:
        alcohol = vals["alcohol_g"]
    elif "alcohol_vol" in vals:
        alcohol = vals["alcohol_vol"] * ALCOHOL_G_PER_ML

    if errors:
        return {"errors": errors, "warnings": warnings, "notes": notes}

    from_macros: float | None = None
    if any(x is not None for x in (protein, fat, carbs, fiber, alcohol)):
        from_macros = (
            4.0 * (protein or 0.0)
            + 4.0 * (carbs or 0.0)
            + 9.0 * (fat or 0.0)
            + 2.0 * (fiber or 0.0)
            + 7.0 * (alcohol or 0.0)
        )

    missing_macros = [
        name
        for name, val in (("protein_g", protein), ("fat_g", fat), ("carbs", carbs))
        if val is None
    ]
    if missing_macros:
        warnings.append(f"{prefix}: missing {', '.join(missing_macros)}; counted as 0 → give fat_g, carbs and protein_g: copied from the source, or estimated")

    kcal: float | None = None
    if "calories_kcal" in vals:
        kcal = vals["calories_kcal"]
    elif "energy_kj" in vals:
        kcal = vals["energy_kj"] / KJ_PER_KCAL
    elif from_macros is not None:
        kcal = from_macros

    if kcal is None:
        errors.append(f"{prefix}: no kcal, given or computed from macros → give the macros, or the label's energy")
        return {"errors": errors, "warnings": warnings, "notes": notes}

    water: float | None = None
    if hydration is True:
        if alcohol is not None and alcohol > 0:
            warnings.append(f"{prefix}: hydration is true on a drink with alcohol → leave hydration out for drinks with alcohol")
        solids_basis = (
            (protein or 0.0)
            + (fat or 0.0)
            + (carbs or 0.0)
            + (fiber or 0.0)
            + (salt or 0.0)
            + (alcohol or 0.0)
        )
        water = basis_amount - solids_basis
        if water < 0:
            errors.append(f"{prefix}: solids ({fmt_num(solids_basis, 2)} g) exceed basis_amount ({basis_amount}) → check the values and basis_amount against the source")
            return {"errors": errors, "warnings": warnings, "notes": notes}

    basis_f = float(basis_amount)
    per100: dict[str, float | None] = {
        "kcal": scale_per100(kcal, basis_f),
        "protein_g": scale_per100(protein, basis_f),
        "fat_g": scale_per100(fat, basis_f),
        "carbs_g": scale_per100(carbs, basis_f),
        "fiber_g": scale_per100(fiber, basis_f),
        "salt_g": scale_per100(salt, basis_f),
        "alcohol_g": scale_per100(alcohol, basis_f),
        "water_ml": scale_per100(water, basis_f),
    }

    # Food checks on per 100 (matching src/core/checks.ts & docs/food-data.md)
    solids_per100 = sum(
        per100[k] or 0.0 for k in ("protein_g", "fat_g", "carbs_g", "fiber_g", "salt_g", "alcohol_g")
    )
    if basis_unit == "g" and solids_per100 > 100.0 * (1.0 + TOLERANCE_SHARE):
        errors.append(f"{prefix}: mass per 100 g is {fmt_num(solids_per100, 1)} g (> 110 g) → check the values and basis_amount against the source")

    from_macros_per100 = scale_per100(from_macros, basis_f)
    if from_macros_per100 is not None and not agree(per100["kcal"], from_macros_per100):
        warnings.append(
            f"{prefix}: kcal ({fmt_num(per100['kcal'], 1)}) disagrees with macros ({fmt_num(from_macros_per100, 1)} kcal) per 100 {basis_unit} → copied exactly from a label: keep it and tell the user; else fix the values"
        )

    if per100["salt_g"] is not None and per100["salt_g"] > SALT_LIMIT:
        warnings.append(f"{prefix}: salt is {fmt_num(per100['salt_g'], 2)} g per 100 {basis_unit} (> 5 g) → plausible only for very salty foods; check salt against sodium")

    if errors:
        return {"errors": errors, "warnings": warnings, "notes": notes}

    # Compute portion totals using exact millionths when unit-scaled (matches src/core/nutrition.ts)
    portion: dict[str, float | None] = {}
    if total_amount is not None and eaten_count is not None and eaten_unit_size is not None:
        micro = thousandths(eaten_count) * thousandths(eaten_unit_size)
        denom = 100 * (THOUSANDTHS ** 2)
        for key, value in per100.items():
            portion[key] = (value * micro / denom) if value is not None else None
        total_amount_clean = clean_num(eaten_count * eaten_unit_size)
    else:
        total_amount_clean = None

    return {
        "errors": errors,
        "warnings": warnings,
        "notes": notes,
        "dish_ru": clean_text(record.get("dish_ru")),
        "name": label,
        "source": source,
        "reference": clean_text(record.get("reference")),
        "reference_id": clean_text(record.get("reference_id")),
        "basis_unit": basis_unit,
        "amount_label": amount_label,
        "unit_labels": unit_labels,
        "total_amount": total_amount_clean,
        "per100": per100,
        "portion": portion,
    }


MAIN_NUTRIENTS = ("kcal", "protein_g", "fat_g", "carbs_g")


def format_nutrients(values: dict[str, float | None], keys: tuple[str, ...] | None = None) -> str:
    """kcal always; other nutrients when above 0 after rounding; `keys` limits which."""
    parts: list[str] = []
    kcal = values.get("kcal")
    if kcal is not None:
        parts.append(f"{fmt_num(kcal, 0)} kcal")
    for key, word, unit in TOTAL_NUTRIENTS[1:]:
        if keys is not None and key not in keys:
            continue
        val = values.get(key)
        if val is None:
            continue
        decimals = {"water_ml": 0, "salt_g": 2}.get(key, 1)
        if round_stored(val, decimals) == 0:
            continue
        parts.append(f"{word} {fmt_num(val, decimals)} {unit}")
    return ", ".join(parts)


def sum_portions(items: list[dict[str, Any]]) -> dict[str, float | None]:
    """Totals of the portions; kcal as the sum of each food's kcal as shown, so the lines add up."""
    totals: dict[str, float | None] = {
        key: sum(res["portion"].get(key) or 0.0 for res in items) for key, _, _ in TOTAL_NUTRIENTS
    }
    totals["kcal"] = sum(round_stored(res["portion"].get("kcal") or 0.0, 0) for res in items)
    return totals


def dish_amount_label(items: list[dict[str, Any]]) -> str:
    units = {res["basis_unit"] for res in items}
    if len(units) == 1:
        unit = next(iter(units))
        total_amt = sum(res["total_amount"] for res in items if res["total_amount"] is not None)
        return f"{fmt_num(total_amt, 3)} {unit}, "
    return ""


def source_label(res: dict[str, Any]) -> str:
    if res["source"] == "reference":
        return f"reference ({res['reference']} {res['reference_id']})"
    return res["source"]


def check_section(errors: list[str], warnings: list[str], notes: list[str]) -> list[str]:
    lines = ["CHECK"]
    lines += [f"error: {e}" for e in errors]
    lines += [f"warning: {w}" for w in warnings]
    lines += [f"note: {n}" for n in notes]
    if len(lines) == 1:
        lines.append("none")
    return lines


def summary_section(results: list[dict[str, Any]]) -> list[str]:
    """The text to present: foods by dish, with amounts and kcal; or values per 100 without amounts."""
    has_meal = all(res["total_amount"] is not None for res in results)
    groups: list[tuple[str, list[dict[str, Any]]]] = []
    for res in results:
        dish = res["dish_ru"]
        if groups and groups[-1][0] == dish and dish:
            groups[-1][1].append(res)
        else:
            groups.append((dish, [res]))

    lines = ["SUMMARY"]
    for dish, items in groups:
        if len(lines) > 1:
            lines.append("")
        if dish:
            if has_meal:
                totals = format_nutrients(sum_portions(items), MAIN_NUTRIENTS)
                lines.append(f"**{dish}**: {dish_amount_label(items)}{totals}")
            else:
                lines.append(f"**{dish}**")
        for res in items:
            bullet = "- " if dish else ""
            name = res["name"] if dish else f"**{res['name']}**"
            if has_meal:
                kcal = fmt_num(res["portion"]["kcal"], 0)
                lines.append(f"{bullet}{name}: {res['amount_label']}; {kcal} kcal; {source_label(res)}")
            else:
                lines.append(f"{bullet}{name}; {source_label(res)}")
                lines.append(f"  per 100 {res['basis_unit']}: {format_nutrients(res['per100'])}")
                if res["unit_labels"]:
                    lines.append(f"  units: {', '.join(res['unit_labels'])}")
    if has_meal:
        lines.append("")
        lines.append(f"Total: {format_nutrients(sum_portions(results))}")
    return lines


def run(raw_input: str) -> tuple[int, str]:
    """CHECK only on an error; CHECK, SUMMARY and SHARE (the input, one minified line) on success."""
    text = extract_json(raw_input).strip()
    if not text:
        return 1, "\n".join(check_section(["empty input → pass {\"foods\":[...]} on stdin"], [], []))

    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        return 1, "\n".join(
            check_section([f"invalid JSON ({exc.msg} at line {exc.lineno}, col {exc.colno}) → fix the JSON"], [], [])
        )

    if not isinstance(data, dict) or not isinstance(data.get("foods"), list) or not data["foods"]:
        return 1, "\n".join(
            check_section(["input must be a JSON object with a non-empty 'foods' array → {\"foods\":[...]}"], [], [])
        )

    results = [process_food(item, i) for i, item in enumerate(data["foods"], 1)]
    errors = [err for res in results for err in res["errors"]]
    warnings = [warn for res in results for warn in res["warnings"]]
    notes = [note for res in results for note in res["notes"]]

    if len(results) > 1:
        for i, (item, res) in enumerate(zip(data["foods"], results), 1):
            if isinstance(item, dict) and "amount" not in item and not res["errors"]:
                errors.append(
                    f"Food #{i} ({res['name']}): no amount → with several foods, every food has an amount"
                )

    seen_dishes: set[str] = set()
    prev_dish = ""
    for res in results:
        dish = res.get("dish_ru", "")
        if dish and dish != prev_dish and dish in seen_dishes:
            warnings.append(f"Dish '{dish}': its foods are not next to each other → put them together")
        if dish:
            seen_dishes.add(dish)
        prev_dish = dish

    lines = check_section(errors, warnings, notes)
    if errors:
        return 1, "\n".join(lines)
    lines += [""] + summary_section(results)
    lines += ["", "SHARE", json.dumps(data, ensure_ascii=False, separators=(",", ":"))]
    return 0, "\n".join(lines)


def main(argv: list[str]) -> int:
    if len(argv) > 2 or (len(argv) == 2 and argv[1] in ("-h", "--help")):
        print("Usage: report.py [FILE]\nReads {\"foods\":[...]} from FILE, or from stdin.")
        return 0 if len(argv) == 2 and argv[1] in ("-h", "--help") else 1

    if len(argv) == 2 and argv[1] != "-":
        if not os.path.isfile(argv[1]):
            print("\n".join(check_section(
                [f"no file {argv[1]!r} → write the records to a file and pass its path, or pass them on stdin"],
                [], [])))
            return 1
        with open(argv[1], encoding="utf-8") as f:
            raw = f.read()
    else:
        raw = sys.stdin.read()

    code, output = run(raw)
    print(output)
    return code


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
