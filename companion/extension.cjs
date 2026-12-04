const vscode = require("vscode");

let bridge;
let starting = false;

function activate(context) {
  const output = vscode.window.createOutputChannel("JobFitPilot");
  context.subscriptions.push(output);
  const report = error => {
    output.appendLine(error.message);
    vscode.window.showErrorMessage(`JobFitPilot: ${error.message}`);
  };
  const copyToken = async () => {
    if (!bridge) throw new Error("Run JobFitPilot: Start Companion first.");
    await vscode.env.clipboard.writeText(bridge.token);
    vscode.window.showInformationMessage("Pairing token copied. Paste it in the browser extension's Profile. Treat it as a password.");
  };
  const command = (id, action) => context.subscriptions.push(
    vscode.commands.registerCommand(id, async () => {
      try { await action(); } catch (error) { report(error); }
    })
  );
  command("localJobCopilot.start", async () => {
    if (bridge || starting) {
      vscode.window.showInformationMessage("Companion already running or starting. Stop it before changing the model or browser pairing.");
      return;
    }
    starting = true;
    try {
      const id = await vscode.window.showInputBox({
        title: "Pair your JobFitPilot browser extension",
        prompt: "Copy the 32-character ID from chrome://extensions or edge://extensions.",
        value: context.globalState.get("browserExtensionId", ""),
        ignoreFocusOut: true,
        validateInput: value => /^[a-p]{32}$/.test(value.trim()) ? null : "Enter a valid 32-character browser extension ID."
      });
      if (id === undefined) return;
      const approved = await vscode.window.showWarningMessage(
        "The companion sends the resume and job text you choose to Copilot's hosted model. Requests use your account allowance and may incur charges under your plan. Only pair your own extension; keep VS Code open.",
        { modal: true }, "Continue"
      );
      if (approved !== "Continue") return;
      const models = await vscode.lm.selectChatModels({ vendor: "copilot" });
      if (!models.length) throw new Error("No Copilot models are available. Sign in, enable GitHub Copilot and check your organization's policy.");
      const picked = await vscode.window.showQuickPick(models.map(model => ({
        label: model.name, description: `${model.id} | ${model.family}`, model
      })), { title: "Choose the companion model (account usage limits apply)", ignoreFocusOut: true });
      if (!picked) return;
      const [{ startBridge }, { generateWithModel }] = await Promise.all([
        import("./server.js"), import("./model.js")
      ]);
      await context.globalState.update("browserExtensionId", id.trim());
      bridge = await startBridge({
        origin: `chrome-extension://${id.trim()}`,
        model: { id: picked.model.id, name: picked.model.name },
        generate: (payload, signal) => generateWithModel(vscode, picked.model, payload, signal),
        onError: report
      });
      output.appendLine(`Companion started on 127.0.0.1:${bridge.port}; model: ${picked.model.name}. Request contents and tokens are not logged.`);
      vscode.window.showInformationMessage(
        `JobFitPilot companion is ready using ${picked.model.name}. Select VS Code companion in your browser Profile.`,
        "Copy Pairing Token"
      ).then(action => action ? copyToken() : undefined).then(undefined, report);
    } finally {
      starting = false;
    }
  });
  command("localJobCopilot.stop", async () => {
    if (starting && !bridge) throw new Error("Setup is in progress. Cancel its prompt before stopping.");
    if (bridge) {
      await bridge.stop();
      bridge = undefined;
    }
    vscode.window.showInformationMessage("JobFitPilot companion stopped. Old pairing tokens no longer work.");
  });
  command("localJobCopilot.copyToken", copyToken);
}

async function deactivate() {
  if (bridge) await bridge.stop();
  bridge = undefined;
}

module.exports = { activate, deactivate };
