.PHONY: eval test typecheck

eval:
	cd grader && .venv/bin/python -m evals.run_eval

eval-check:
	cd grader && .venv/bin/python -m evals.run_eval --check

test:
	npm test

typecheck:
	npm run typecheck

grader-test:
	cd grader && .venv/bin/pytest -q
