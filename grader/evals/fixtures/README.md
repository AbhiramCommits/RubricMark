# Mock replay fixtures

`replay.json` is a synthetic replay file, not recorded live model output.

It is generated from `../data/labeled_set.jsonl` by `../build_fixtures.py`. Each
criterion starts at the human-labeled score and is shifted by at most one point
using a deterministic hash, so the mock tier behaves like a model that is
usually but not perfectly aligned. Rationales are explicitly prefixed
"Synthetic replay fixture".

The mock tier validates the client interface, JSON parsing, span verification,
and reporting paths. It must never be used as evidence of Claude quality.
