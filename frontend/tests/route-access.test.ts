import assert from "node:assert/strict";
import test from "node:test";
import { getRoleRedirect, requiresSession } from "../server/auth/route-access.ts";

test("GUEST is redirected from every host page under /dashboard", () => {
  for (const path of [
    "/dashboard",
    "/dashboard/properties",
    "/dashboard/onboarding",
    "/dashboard/deposits/new",
    "/dashboard/deposits/abc123/claim",
  ]) {
    assert.equal(getRoleRedirect(path, "GUEST"), "/mis-solicitudes", path);
  }
});

test("HOST and ADMIN_MEDIATOR keep access to host pages", () => {
  for (const role of ["HOST", "ADMIN_MEDIATOR"]) {
    assert.equal(getRoleRedirect("/dashboard/properties", role), null);
    assert.equal(getRoleRedirect("/dashboard/deposits/new", role), null);
  }
});

test("admin pages still redirect non-admins to /dashboard", () => {
  assert.equal(getRoleRedirect("/admin/disputes", "HOST"), "/dashboard");
  assert.equal(getRoleRedirect("/admin", "GUEST"), "/dashboard");
  assert.equal(getRoleRedirect("/admin/disputes", "ADMIN_MEDIATOR"), null);
});

test("lookalike paths are not treated as dashboard or admin", () => {
  assert.equal(getRoleRedirect("/dashboardx", "GUEST"), null);
  assert.equal(getRoleRedirect("/administrator", "HOST"), null);
  assert.equal(getRoleRedirect("/mis-solicitudes", "GUEST"), null);
});

test("session is required for dashboard, admin and mis-solicitudes pages", () => {
  for (const path of [
    "/dashboard",
    "/dashboard/properties",
    "/admin",
    "/admin/disputes",
    "/mis-solicitudes",
  ]) {
    assert.equal(requiresSession(path), true, path);
  }
});

test("public pages and lookalike paths do not require a session", () => {
  for (const path of [
    "/",
    "/login",
    "/dashboardx",
    "/administrator",
    "/mis-solicitudes/extra",
    "/mis-solicitudesx",
  ]) {
    assert.equal(requiresSession(path), false, path);
  }
});
