import { capture } from "./capture.ts";
import assert from "node:assert/strict";
const response = capture({
  markdown: "Intro. | Ace Roof | Local Co |",
  items: [
    { type: "chat_gpt_text", markdown: "Intro." },
    { type: "chat_gpt_table", markdown: "| Ace Roof |" },
    { type: "chat_gpt_local_businesses", items: [{ title: "Local Co", url: "https://local.example/" }] },
    { type: "chat_gpt_navigation_list", items: [{ title: "Publisher" }] },
    { type: "chat_gpt_images", markdown: "Unrelated brand" },
  ]
});
assert.equal(response.text, "Intro.");
assert.deepEqual(response.additional.map(b => b.text), ["| Ace Roof |", "Local Co"]);
assert.equal(response.additional[1].cards[0].url, "https://local.example/");
assert.equal(response.answer_blocks.length,3);
const gemini = capture({ items: [
  { type: "gemini_text", text: "Here are three." },
  { type: "gemini_table", rows: [["Business"], ["Alpha"], ["Beta"], ["Gamma"]] },
  { type: "gemini_text", text: "How to choose." },
]});
assert.equal(gemini.text, "Here are three.\nHow to choose.");
assert.equal(gemini.additional[0].text, "Business | Alpha | Beta | Gamma");
assert.equal(capture({markdown:"Backup"}).text,"Backup");
assert.equal(capture({items:[]}).text,"");
assert.equal(capture({items:[{type:"gemini_table",markdown:"| Alpha |"}]}).additional.length,1);
console.log("Capture checks passed.");
