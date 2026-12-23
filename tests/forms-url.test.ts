import assert from "node:assert/strict";
import test from "node:test";
import { normalizeFormInput } from "../lib/forms-url.ts";

test("accepts Microsoft Forms short and response links", () => {
  assert.equal(
    normalizeFormInput("https://forms.office.com/r/AbCdEf12"),
    "https://forms.office.com/r/AbCdEf12",
  );
  assert.match(
    normalizeFormInput(
      "https://forms.office.com/Pages/ResponsePage.aspx?id=vv3-4-n3G0ClGjVeAbBaiTl77FRni7VKqKZA6go_ThlUMkRZTllHV0I4RDFQODdEMlBXMUExMTJFNS4u",
    ),
    /^https:\/\/forms\.cloud\.microsoft\/Pages\/ResponsePage\.aspx\?id=/,
  );
});

test("rejects non-forms hosts and edit links", () => {
  assert.throws(() => normalizeFormInput("https://example.com/form"), /Microsoft Forms/);
  assert.throws(
    () => normalizeFormInput("https://forms.office.com/Pages/DesignPageV2.aspx?id=vv3-4-n3G0ClGjVeAbBaiTl77FRni7VKqKZA6go_ThlUMkRZTllHV0I4RDFQODdEMlBXMUExMTJFNS4u"),
    /تعديل/,
  );
});
