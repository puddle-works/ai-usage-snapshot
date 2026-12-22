include puddle.mk
# amp usage, the one program it runs
ACCEPTED_WARNINGS = deno-command

.PHONY: test
test: ## Run every extension test
	$(DENO) test --allow-read extensions/models/
