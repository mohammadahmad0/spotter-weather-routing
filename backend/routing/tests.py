"""Unit tests for the risk rules — every threshold from the brief,
including the boundary values and the load rules."""

from django.test import TestCase

from . import risk


def cp(mile, level):
    return {"mile": mile, "risk": {"level": level,
                                   "score": risk.RISK_SCORES[level]}}


class WindClassificationTests(TestCase):
    def test_boundaries(self):
        self.assertEqual(risk.classify_wind(24.9), "Low")
        self.assertEqual(risk.classify_wind(25), "Moderate")
        self.assertEqual(risk.classify_wind(34), "Moderate")
        self.assertEqual(risk.classify_wind(35), "High")
        self.assertEqual(risk.classify_wind(44), "High")
        self.assertEqual(risk.classify_wind(45), "Severe")
        self.assertEqual(risk.classify_wind(54), "Severe")
        self.assertEqual(risk.classify_wind(55), "No Travel")
        self.assertEqual(risk.classify_wind(80), "No Travel")


class RainClassificationTests(TestCase):
    def test_boundaries(self):
        self.assertEqual(risk.classify_rain(0.09), "Low")
        self.assertEqual(risk.classify_rain(0.10), "Moderate")
        self.assertEqual(risk.classify_rain(0.25), "High")
        self.assertEqual(risk.classify_rain(0.50), "Severe")
        self.assertEqual(risk.classify_rain(1.00), "Severe")
        self.assertEqual(risk.classify_rain(1.01), "No Travel")


class SnowClassificationTests(TestCase):
    def test_boundaries(self):
        self.assertEqual(risk.classify_snow(0.49), "Low")
        self.assertEqual(risk.classify_snow(0.5), "Moderate")
        self.assertEqual(risk.classify_snow(1.0), "High")
        self.assertEqual(risk.classify_snow(2.0), "Severe")
        self.assertEqual(risk.classify_snow(3.0), "Severe")
        self.assertEqual(risk.classify_snow(3.01), "No Travel")


class CheckpointClassificationTests(TestCase):
    def test_worst_condition_wins(self):
        result = risk.classify_checkpoint(20, 0.6, 0.1, 10_000)
        self.assertEqual(result["level"], "Severe")
        self.assertIn("rain", result["factors"])

    def test_load_rule_wind_55_any_load(self):
        result = risk.classify_checkpoint(55, 0, 0, 1_000)
        self.assertEqual(result["level"], "No Travel")

    def test_load_rule_45_to_54_heavy_load(self):
        heavy = risk.classify_checkpoint(50, 0, 0, 30_001)
        self.assertEqual(heavy["level"], "No Travel")
        light = risk.classify_checkpoint(50, 0, 0, 30_000)
        self.assertEqual(light["level"], "Severe")

    def test_load_rule_35_to_44_very_heavy_load(self):
        heavy = risk.classify_checkpoint(40, 0, 0, 40_001)
        self.assertEqual(heavy["level"], "Severe")
        light = risk.classify_checkpoint(40, 0, 0, 40_000)
        self.assertEqual(light["level"], "High")

    def test_load_rule_never_deescalates(self):
        # Wind 40 + heavy load escalates High -> Severe, but rain already
        # Severe stays Severe (not demoted).
        result = risk.classify_checkpoint(40, 0.6, 0, 45_000)
        self.assertEqual(result["level"], "Severe")


class RouteSummaryTests(TestCase):
    def test_mileage_attribution(self):
        checkpoints = [cp(0, "Low"), cp(25, "High"), cp(50, "Severe"),
                       cp(75, "No Travel")]
        summary = risk.summarize_route(checkpoints)
        self.assertEqual(summary["high_miles"], 25)
        self.assertEqual(summary["severe_miles"], 50)  # Severe + No Travel
        self.assertEqual(summary["no_travel_miles"], 25)
        self.assertTrue(summary["has_no_travel"])

    def test_recommendation_priority(self):
        # Fewer Severe miles beats shorter time.
        slow_safe = {"duration_seconds": 9999, "summary": {
            "severe_miles": 0, "high_miles": 0, "avg_risk": 0.5}}
        fast_risky = {"duration_seconds": 100, "summary": {
            "severe_miles": 10, "high_miles": 0, "avg_risk": 0.1}}
        self.assertLess(risk.recommendation_key(slow_safe),
                        risk.recommendation_key(fast_risky))
        # Fewer High miles beats lower average risk.
        low_high = {"duration_seconds": 9999, "summary": {
            "severe_miles": 0, "high_miles": 1, "avg_risk": 2.0}}
        high_avg = {"duration_seconds": 100, "summary": {
            "severe_miles": 0, "high_miles": 5, "avg_risk": 0.1}}
        self.assertLess(risk.recommendation_key(low_high),
                        risk.recommendation_key(high_avg))
