// Which company's database this call runs against (G5). In multi-company mode the
// office serves many companies from one process, so anything cached per database
// (the sync table config, the instance id) is cached per company, never shared.
// Single-company mode has no tenant: one key.
import { tenantConnectionManager } from "../../utils/tenantConnectionManager";

export const SINGLE_TENANT_KEY = "_single";

export const currentTenantKey = (): string => tenantConnectionManager.getCurrentTenantId() ?? SINGLE_TENANT_KEY;
