import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  getPaymentProof, paymentProofImage, uploadPaymentProof, type PaymentProofKind, type PaymentProofStatus,
} from './api';
import ReportContentSheet from './ReportContentSheet';
import T from './T';
import { SPACING } from './theme';
import { Button, Sheet, useToast } from './ui';

type Target = { tripId: string; kind: PaymentProofKind; sourceId: string };

type ProofScope = {
  tripId: string;
  accountId: string;
  readStatus: (kind: PaymentProofKind, sourceId: string) => Promise<PaymentProofStatus | null>;
  refresh: () => void;
  cancel: () => void;
};

const ProofScopeContext = createContext<ProofScope | null | undefined>(undefined);
const MAX_STATUS_REQUESTS = 4;

export function PaymentProofScope({ tripId, accountId, online, readSnapshot, children }: {
  tripId: string;
  accountId?: string;
  online: boolean;
  readSnapshot: object | null;
  children: React.ReactNode;
}) {
  const [revision, setRevision] = useState(0);
  const scope = useMemo<ProofScope | null>(() => {
    if (!accountId || !online) return null;

    const reads = new Map<string, Promise<PaymentProofStatus | null>>();
    // The screen mounts its payment history together. Limit how many status reads run at once.
    const lanes: Promise<void>[] = [];
    let nextLane = 0;
    let controller: AbortController | undefined;
    return {
      tripId,
      accountId,
      readStatus(kind, sourceId) {
        const key = `${kind}:${sourceId}`;
        const existing = reads.get(key);
        if (existing) return existing;

        const { signal } = (controller ??= new AbortController());
        const lane = nextLane++ % MAX_STATUS_REQUESTS;
        const read = (lanes[lane] ?? Promise.resolve())
          .then(() => signal.aborted ? null : getPaymentProof(tripId, kind, sourceId, signal))
          .catch(() => null);
        lanes[lane] = read.then(() => undefined);
        reads.set(key, read);
        return read;
      },
      refresh: () => setRevision(value => value + 1),
      cancel() {
        controller?.abort();
        controller = undefined;
        reads.clear();
        lanes.length = 0;
        nextLane = 0;
      },
    };
    // A new trip read or an upload invalidates all proof status from this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, online, tripId, readSnapshot, revision]);

  useEffect(() => () => scope?.cancel(), [scope]);
  return <ProofScopeContext.Provider value={scope}>{children}</ProofScopeContext.Provider>;
}

export default function PaymentProofButton(props: Target) {
  const scope = useContext(ProofScopeContext);
  if (scope === undefined) return <StandaloneProofButton {...props} />;
  if (!scope || scope.tripId !== props.tripId) return null;
  return <AvailableProofButton key={JSON.stringify([scope.accountId, props.tripId, props.kind, props.sourceId])}
    target={props} scope={scope} />;
}

function AvailableProofButton({ target, scope }: { target: Target; scope: ProofScope }) {
  const { kind, sourceId } = target;
  const toast = useToast();
  const [result, setResult] = useState<{ scope: ProofScope; status: PaymentProofStatus | null }>();
  const [openedScope, setOpenedScope] = useState<ProofScope | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    void scope.readStatus(kind, sourceId).then(status => {
      if (active) setResult({ scope, status });
    });
    return () => { active = false; };
  }, [scope, kind, sourceId]);

  useEffect(() => () => { uploadRequest.current?.abort(); }, []);

  async function attach() {
    if (uploadRequest.current) return;
    const request = new AbortController();
    uploadRequest.current = request;
    setUploading(true);
    try {
      const uploaded = await pickAndUploadProof(target, request.signal);
      if (uploaded && !request.signal.aborted) scope.refresh();
    } catch (error) {
      if (!request.signal.aborted) {
        toast.show(error instanceof Error ? error.message : 'Could not attach payment proof.', 'error');
      }
    } finally {
      uploadRequest.current = null;
      if (!request.signal.aborted) setUploading(false);
    }
  }

  const status = result?.scope === scope ? result.status : null;
  if (status?.id) return (
    <>
      <Button label="View payment proof" icon="image" variant="secondary" size="sm"
        onPress={() => setOpenedScope(scope)} testID={`payment-proof-${sourceId}`} />
      {openedScope === scope ? (
        <PaymentProofSheet {...target} initialStatus={status} onClose={() => setOpenedScope(null)} />
      ) : null}
    </>
  );
  return status?.can_attach ? (
    <Button label="Attach proof" icon="image" variant="secondary" size="sm"
      onPress={() => { void attach(); }} loading={uploading} disabled={uploading}
      testID={`payment-proof-attach-${sourceId}`} />
  ) : null;
}

async function pickAndUploadProof({ tripId, kind, sourceId }: Target, signal?: AbortSignal) {
  const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 });
  const asset = pick.assets?.[0];
  if (pick.canceled || !asset || signal?.aborted) return false;
  await uploadPaymentProof(tripId, kind, sourceId, {
    uri: asset.uri, mimeType: asset.mimeType, fileName: asset.fileName ?? undefined,
  });
  return true;
}

function StandaloneProofButton(props: Target) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button label="Payment proof" icon="image" variant="secondary" size="sm"
        onPress={() => setOpen(true)} testID={`payment-proof-${props.sourceId}`} />
      {open ? <PaymentProofSheet {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PaymentProofSheet({ tripId, kind, sourceId, initialStatus, onClose }: Target & {
  initialStatus?: PaymentProofStatus;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<PaymentProofStatus>();
  const [image, setImage] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    async function load() {
      try {
        const info = revision === 0 && initialStatus
          ? initialStatus
          : await getPaymentProof(tripId, kind, sourceId, request.signal);
        if (request.signal.aborted) return;
        setStatus(info);
        if (info.id) {
          const uri = await paymentProofImage(tripId, kind, sourceId, request.signal);
          if (!request.signal.aborted) setImage(uri);
        }
      } catch (err) {
        if (!request.signal.aborted) setError((err as Error).message);
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }
    setLoading(true);
    setError('');
    setImage(undefined);
    void load();
    return () => request.abort();
  }, [tripId, kind, sourceId, initialStatus, revision]);

  async function attach() {
    setUploading(true);
    setError('');
    try {
      if (await pickAndUploadProof({ tripId, kind, sourceId })) setRevision(current => current + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  if (reporting && status?.id) {
    return <ReportContentSheet tripId={tripId} target={{ target_type: 'payment_proof', target_id: status.id }}
      onClose={onClose} />;
  }

  return (
    <Sheet visible title="Payment proof" onClose={onClose} closeLabel="Close payment proof"
      testID="payment-proof-sheet" trapFocus restrainedMotion>
      <View style={styles.content}>
        {image ? <Image source={{ uri: image }} resizeMode="contain" style={styles.image}
          accessibilityLabel="Attached payment proof" /> : null}
        {loading ? <T muted>Loading payment proof…</T> : null}
        {error ? <T accessibilityRole="alert">{error}</T> : null}
        {!loading && !status?.id && !error ? <T muted>No payment proof attached.</T> : null}
        {!loading && !initialStatus && status?.can_attach ? (
          <Button label="Attach proof image" icon="image" variant="secondary" onPress={attach}
            loading={uploading} disabled={uploading} />
        ) : null}
        {!loading && status?.id && (!initialStatus || image) ? (
          <Button label="Report this image" variant="ghost" onPress={() => setReporting(true)} />
        ) : null}
        {!loading && error && (initialStatus || !status?.can_attach) ? (
          <Button label="Try again" variant="secondary" onPress={() => setRevision(current => current + 1)} />
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: SPACING.sm, paddingBottom: SPACING.md },
  image: { width: '100%', height: 240 },
});
