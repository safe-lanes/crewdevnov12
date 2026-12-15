# Crewing menu access API

`GET /api/v2/admin/access-control/my-menus` returns the active Crewing menu tree
and the caller role's effective permissions. The response has the same shape as
Technical's `GET /technical/api/access-control/my-menus`, so the SAIL landing page
can render both modules the same way.

```sh
curl -H "Authorization: Bearer <jwt>" \
  "https://<your-host>/api/v2/admin/access-control/my-menus"
```

## How the role is resolved

1. The JWT is verified by `authMiddleware` (`JWT_SECRET`). Tenant binding uses the
   `domain` claim, or the `x-tenant-id` header.
2. The `role` claim (role **name**) is trimmed and compared case-insensitively
   with `adm_rolemaster_ac.assigned_role`. Only active, non-deleted roles are
   compared.
3. Exactly one match gives the role's `ruid`. Its `adm_roleaccess_ac` rows produce
   the flags.

The parent app's `roleId` claim is its own primary key, not a Crewing `ruid`, so
it is ignored. A `?roleRuid=` query parameter is also ignored: the role always
comes from the token.

## Response (200)

```jsonc
{
  "scope": "crewing",
  "role": { "ruid": "<adm_rolemaster_ac.ruid>" },
  "modules": {
    "hasAccess": true,                 // true only if at least one menu has view = 1
    "menus": [
      {
        "menuId": "<muid>", "menuName": "Recruitment", "shortCode": "Recruitment",
        "displayName": "Recruitment", "iconName": "UserPlus", "route": "/recruitment",
        "moduleId": 0, "isMain": 0, "sortOrder": 2,
        "view": 1, "create": 0, "edit": 0, "delete": 0,
        "children": [ /* same item shape, nested */ ]
      }
    ]
  }
}
```

Rules:
- Only active, non-deleted menus are included. They are nested by `parent_menu` (the parent's muid) and sorted by `sort_order`, then `id`.
- Flags are `1`/`0` and come from the role's `adm_roleaccess_ac` row. A menu with no row gets all `0`.
- A top-level menu with children has `view = 1` when any descendant is viewable.
- `Access Control`: `view` follows the role's Access Control management authority, the same rule as the UI. `Admin` is also visible when the role has that authority.
- `hasAccess` is `true` only when at least one menu, at any level, has `view = 1`.

## Errors

| Status | Body | Cause |
|---|---|---|
| 401 | `{ error: "unauthorized" \| "invalid_token" \| "token_expired" }` | missing, invalid or expired JWT |
| 403 | `{ error: "forbidden", reason: "role_claim_missing" }` | the JWT has no `role` claim |
| 403 | `{ error: "forbidden", reason: "role_not_matched" }` | no active role has that name |
| 403 | `{ error: "forbidden", reason: "role_ambiguous" }` | more than one active role has that name |
| 500 | `{ error: "Failed to fetch Crewing menu access" }` | unexpected failure |

## Pending

Each menu item's `moduleId` comes from `CREWING_MODULE_ID`
(`server/v2/admin/services/menuAccessService.ts`), which is still a placeholder (`0`).
Set it from the Crewing row of the SAIL parent modules table.
