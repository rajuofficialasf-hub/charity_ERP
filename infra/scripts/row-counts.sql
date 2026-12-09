-- The row counts a backup records before and after its dump, and the restore drill compares.
-- Only business tables, which are never hard-deleted, so the dump's count lies between the two.
select 'users', count(*) from users
union all select 'volunteers', count(*) from volunteers
union all select 'beneficiaries', count(*) from beneficiaries
union all select 'applications', count(*) from applications
union all select 'projects', count(*) from projects
union all select 'payments', count(*) from payments
union all select 'files', count(*) from files
union all select 'audit_log', count(*) from audit_log;
