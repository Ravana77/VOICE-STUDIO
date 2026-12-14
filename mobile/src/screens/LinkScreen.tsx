// Pairs the phone with Voice Studio on a computer by scanning the QR code shown in its Settings.
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useRef, useState } from "react";
import { Linking, View } from "react-native";
import { parsePairing, type Pairing } from "../../../shared/src/link";
import type { Health } from "../../../shared/src/types";
import * as repo from "../db/repo";
import { makeClient, storeLinkKey, deleteLinkKey, useApp } from "../state/app";
import { Body, Button, Card, Field, Notice, Screen, Title } from "../ui/components";
import type { RootParams } from "../nav";
import { errorText, useRootNav } from "./common";

function codeFromParams(p: Record<string, string | undefined> | undefined): string {
  if (!p?.d || !p.k) return "";
  const q = ["v", "h", "p", "d", "k", "n"].filter((k) => p[k] != null).map((k) => `${k}=${encodeURIComponent(p[k] as string)}`);
  return `voicestudio://link?${q.join("&")}`;
}

export default function LinkScreen() {
  const nav = useRootNav();
  const route = useRoute<RouteProp<RootParams, "Link">>();
  const fromLink = codeFromParams(route.params);
  const { db, computer, reloadComputer, changed } = useApp();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState(fromLink);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handled = useRef(false);

  async function link(text: string) {
    setBusy(true);
    setError(null);
    let pairing: Pairing;
    try {
      pairing = parsePairing(text);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
      handled.current = false;
      return;
    }
    try {
      const candidate: repo.Computer = { id: pairing.deviceId, name: pairing.computer, hosts: pairing.hosts, port: pairing.port, paired_at: "", last_ok_at: null, last_host: null };
      const client = makeClient(candidate, pairing.key);
      const health = await client.json<Health>("GET", "/api/health", undefined, undefined, 8000);
      if (health.status !== "ok") throw new Error("Voice Studio on the computer isn't ready yet.");
      if (computer && computer.id !== pairing.deviceId) await deleteLinkKey(computer.id);
      await storeLinkKey(pairing.deviceId, pairing.key);
      await repo.saveComputer(db, { id: pairing.deviceId, name: pairing.computer, hosts: pairing.hosts, port: pairing.port });
      if (client.lastHost) await repo.markComputerSeen(db, pairing.deviceId, client.lastHost);
      await reloadComputer();
      changed();
      nav.goBack();
    } catch (e) {
      setError(`${errorText(e)} Check that the phone is on the same Wi-Fi as the computer, then try again.`);
      handled.current = false;
    } finally {
      setBusy(false);
      setScanning(false);
    }
  }

  async function startScan() {
    setError(null);
    const p = permission?.granted ? permission : await requestPermission();
    if (!p.granted) {
      setError(p.canAskAgain ? "The camera is needed to scan the code. You can paste the code instead." : "Camera access is off for Voice Studio. Turn it on in Settings, or paste the code instead.");
      return;
    }
    handled.current = false;
    setScanning(true);
  }

  return (
    <Screen>
      <Card>
        <Title>On your computer</Title>
        <Body muted>1. Open Voice Studio and go to Settings, Phone link.</Body>
        <Body muted>2. Turn on "Allow linked phones to connect" and tap Pair a phone.</Body>
        <Body muted>3. Scan the code it shows. Keep the phone on the same Wi-Fi as the computer.</Body>
      </Card>
      {scanning ? (
        <View style={{ height: 320, borderRadius: 16, overflow: "hidden" }}>
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            accessibilityLabel="Camera viewfinder for the pairing code"
            onBarcodeScanned={({ data }) => {
              if (handled.current) return;
              handled.current = true;
              link(data);
            }} />
        </View>
      ) : null}
      <Button kind="primary" icon="qr-code-outline" label={scanning ? "Scanning…" : "Scan the code"} busy={busy} disabled={scanning} onPress={startScan} />
      {scanning ? <Button kind="ghost" label="Stop scanning" onPress={() => setScanning(false)} /> : null}
      <Card>
        <Field label="Or paste the pairing code" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} placeholder="voicestudio://link?…" />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button compact label="Paste" icon="clipboard-outline" onPress={async () => setCode(await Clipboard.getStringAsync())} />
          <Button compact kind="primary" label="Link" busy={busy} disabled={!code.trim()} onPress={() => link(code)} />
        </View>
      </Card>
      {fromLink && code === fromLink ? (
        <Notice kind="info">
          A pairing code was opened{route.params?.n ? ` for ${route.params.n}` : ""}. Tap Link only if you just started pairing on your own computer.
        </Notice>
      ) : null}
      {error ? (
        <Notice kind="error" action={/Settings/.test(error) ? <Button compact label="Open Settings" onPress={() => Linking.openSettings()} /> : undefined}>{error}</Notice>
      ) : null}
      <Body small muted>
        The code holds a key that only this phone and your computer know. Everything sent between them is encrypted with it, even on
        your home network. You can unlink the phone at any time from either side.
      </Body>
    </Screen>
  );
}
