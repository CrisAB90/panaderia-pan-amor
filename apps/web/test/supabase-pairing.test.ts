import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseProvider } from '@/lib/data/supabase-provider';
import type { Session } from '@/lib/data/provider';
import { memoryKV } from '@/lib/data/storage';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc }) }));
class TestProvider extends SupabaseProvider {
  sessionForTest(session: Session) {
    this.setState({ session });
    Object.assign(this, { familyId: session.kind === 'member' ? session.familyId : null });
  }
}
const session = (role: 'owner' | 'admin' | 'adult' | 'child'): Session => ({
  kind: 'member', role, familyId: 'family-a', memberId: 'member-a', userId: 'user-a', email: null,
});
function setup(role: 'owner' | 'admin' | 'adult' | 'child' = 'owner') {
  const p = new TestProvider({ url: 'https://example.supabase.co', anonKey: 'test', role: 'app', kv: memoryKV() });
  p.sessionForTest(session(role));
  const reload = vi.spyOn(p as unknown as { reload(): Promise<void> }, 'reload').mockResolvedValue();
  return { p, reload };
}
beforeEach(() => rpc.mockReset());
describe('SupabaseProvider: contrato de confirmación', () => {
  it('preview mapea exclusivamente la identidad y autorización temporal devueltas por RPC', async () => {
    const { p, reload } = setup();
    rpc.mockResolvedValue({ data: [{ confirmation_id: 'receipt', pairing_id: 'request', code: 'ABCD2345',
      device_name: 'TV sala', platform: 'web_tv', expires_at: '2026-12-29T17:00:00Z' }], error: null });
    expect(await p.previewPairing('abcd-2345')).toEqual({ confirmationId: 'receipt', pairingId: 'request',
      code: 'ABCD2345', deviceName: 'TV sala', platform: 'web_tv', expiresAt: '2026-12-29T17:00:00Z' });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('preview_device_pairing', { p_code: 'ABCD2345', p_family: 'family-a' });
    expect(reload).not.toHaveBeenCalled();
  });
  it('preview inválido no canjea ni recarga datos', async () => {
    const { p, reload } = setup();
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await p.previewPairing('ABCD2345')).toBeNull();
    expect(reload).not.toHaveBeenCalled(); expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('confirmar envía la autorización y familia, sin volver a canjear el código', async () => {
    const { p, reload } = setup('admin');
    rpc.mockResolvedValue({ data: 'device-id', error: null });
    expect(await p.claimPairing('receipt')).toBe('ok');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('claim_device_pairing', { p_confirmation: 'receipt', p_family: 'family-a' });
    expect(reload).toHaveBeenCalledOnce();
  });
  it('un canje confirmado no se anuncia fallido si se pierde la recarga', async () => {
    const { p, reload } = setup();
    rpc.mockResolvedValue({ data: 'device-id', error: null }); reload.mockRejectedValue(new Error('offline'));
    expect(await p.claimPairing('receipt')).toBe('ok');
  });
  it('cancelar sólo invalida la autorización sin vincular', async () => {
    const { p, reload } = setup(); rpc.mockResolvedValue({ data: null, error: null });
    await p.cancelPairing('receipt');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('cancel_device_pairing', { p_confirmation: 'receipt' });
    expect(reload).not.toHaveBeenCalled();
  });
  it('servidor rechaza autorización expirada, cancelada o consumida', async () => {
    const { p, reload } = setup(); rpc.mockResolvedValue({ data: null, error: null });
    expect(await p.claimPairing('old-receipt')).toBe('invalid'); expect(reload).not.toHaveBeenCalled();
  });
  it.each(['adult', 'child'] as const)('%s no solicita preview ni confirmación', async (role) => {
    const { p } = setup(role);
    await expect(p.previewPairing('ABCD2345')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(p.claimPairing('receipt')).rejects.toMatchObject({ code: 'forbidden' }); expect(rpc).not.toHaveBeenCalled();
  });
  it('sin sesión y sin conexión no encola autorizaciones', async () => {
    const { p } = setup(); p.sessionForTest({ kind: 'signed-out' });
    await expect(p.previewPairing('ABCD2345')).rejects.toMatchObject({ code: 'forbidden' });
    p.sessionForTest(session('owner')); p.setSimulatedOffline(true);
    await expect(p.claimPairing('receipt')).rejects.toMatchObject({ code: 'offline' });
    expect(rpc).not.toHaveBeenCalled(); expect(p.getState().status.pendingWrites).toBe(0);
  });
  it('respeta rechazo de permisos y bloqueo de intentos en el servidor', async () => {
    const { p } = setup();
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'forbidden' } });
    await expect(p.claimPairing('receipt')).rejects.toThrow(/administrador/);
    rpc.mockResolvedValue({ data: null, error: { code: '54000', message: 'rate_limited' } });
    await expect(p.previewPairing('ABCD2345')).rejects.toThrow(/15 minutos/);
  });
});
