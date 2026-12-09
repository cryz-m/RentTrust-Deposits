import assert from "node:assert/strict";
import test from "node:test";
import { classifyStayRequestsError, STAY_REQUESTS_LOGIN_HREF } from "../lib/stay-requests-load-error.ts";

test("401 maps to the login state", () => {
  assert.equal(classifyStayRequestsError(401), "login");
});

test("500, 403 and network failures map to the retry state", () => {
  assert.equal(classifyStayRequestsError(500), "retry");
  assert.equal(classifyStayRequestsError(403), "retry");
  assert.equal(classifyStayRequestsError(null), "retry");
});

test("login href returns the guest to /mis-solicitudes", () => {
  assert.equal(STAY_REQUESTS_LOGIN_HREF, "/login?next=%2Fmis-solicitudes");
});
