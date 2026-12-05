-- A beneficiary's support is paid once per application (docs/BUSINESS_RULES.md, the payments):
-- a second support payment on the same application is refused by this index as well as by the
-- service. Advances keep no such limit.
CREATE UNIQUE INDEX "payments_support_application_key" ON "payments"("application_id")
  WHERE (type = 'beneficiary_support');
