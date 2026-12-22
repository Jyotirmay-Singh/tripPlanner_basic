import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  getPaymentProof, paymentProofImage, uploadPaymentProof, type PaymentProofKind, type PaymentProofStatus,
} from './api';
import ReportContentSheet from './ReportContentSheet';
import T from './T';
import { SPACING } from './theme';
import { Button, Sheet } from './ui';

type Target = { tripId: string; kind: PaymentProofKind; sourceId: string };

export default function PaymentProofButton(props: Target) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button label="Payment proof" icon="image" variant="secondary" size="sm"
        onPress={() => setOpen(true)} testID={`payment-proof-${props.sourceId}`} />
      {open ? <PaymentProofSheet {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PaymentProofSheet({ tripId, kind, sourceId, onClose }: Target & { onClose: () => void }) {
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
        const info = await getPaymentProof(tripId, kind, sourceId, request.signal);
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
  }, [tripId, kind, sourceId, revision]);

  async function attach() {
    setUploading(true);
    setError('');
    try {
      const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 });
      const asset = pick.assets?.[0];
      if (pick.canceled || !asset) return;
      await uploadPaymentProof(tripId, kind, sourceId, {
        uri: asset.uri, mimeType: asset.mimeType, fileName: asset.fileName ?? undefined,
      });
      setRevision(current => current + 1);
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
        {!loading && status?.can_attach ? (
          <Button label="Attach proof image" icon="image" variant="secondary" onPress={attach}
            loading={uploading} disabled={uploading} />
        ) : null}
        {!loading && status?.id ? (
          <Button label="Report this image" variant="ghost" onPress={() => setReporting(true)} />
        ) : null}
        {!loading && error && !status?.can_attach ? (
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
