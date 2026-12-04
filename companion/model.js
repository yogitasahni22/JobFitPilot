import { buildMessages, parseModelResult } from "../core.js";

export async function generateWithModel(vscode, model, payload, signal) {
  const cancellation = new vscode.CancellationTokenSource();
  const cancel = () => cancellation.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  try {
    const messages = buildMessages(payload.task, payload.resume, payload.job)
      .map(message => vscode.LanguageModelChatMessage.User(message.content));
    let tokens = 0;
    for (const message of messages) {
      tokens += await model.countTokens(message, cancellation.token);
    }
    if (tokens + 256 > model.maxInputTokens) {
      throw new Error("The resume and job exceed this model's input limit. Shorten them and try again.");
    }
    if (signal.aborted) throw signal.reason;
    const response = await model.sendRequest(messages, {}, cancellation.token);
    let content = "";
    for await (const fragment of response.text) {
      if (signal.aborted) throw signal.reason;
      content += fragment;
      if (content.length > 64000) {
        cancellation.cancel();
        throw new Error("The model response is too long. Ask for a shorter draft.");
      }
    }
    if (signal.aborted) throw signal.reason;
    return parseModelResult(payload.task, content);
  } finally {
    signal.removeEventListener("abort", cancel);
    cancellation.dispose();
  }
}
