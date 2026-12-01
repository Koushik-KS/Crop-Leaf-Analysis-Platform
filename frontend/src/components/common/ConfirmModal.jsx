import { useEffect } from 'react';
import { FiAlertTriangle, FiX } from 'react-icons/fi';
import Button from './Button';
import { useLanguage } from '../../context/LanguageContext';

const ConfirmModal = ({
  isOpen,
  title,
  message,
  confirmLabel,
  cancelLabel,
  confirmVariant = 'danger',
  confirmLoading = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
}) => {
  const { t } = useLanguage();
  const resolvedConfirmLabel = confirmLabel || t('common.confirm');
  const resolvedCancelLabel = cancelLabel || t('common.cancel');
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !confirmLoading) {
        onCancel?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, confirmLoading, onCancel]);

  if (!isOpen) return null;

  return (
    <div className="kv-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="kv-modal">
        <div className="kv-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <FiAlertTriangle size={20} color="var(--kv-warning)" />
            <h3 style={{ fontSize: 17, fontWeight: 700 }}>{title}</h3>
          </div>
          <button
            type="button"
            className="kv-btn-ghost"
            style={{ border: 'none', padding: 4, borderRadius: 6 }}
            onClick={onCancel}
            disabled={confirmLoading}
            aria-label={t('common.close')}
          >
            <FiX size={18} />
          </button>
        </div>
        <p style={{ fontSize: 14, color: 'var(--kv-text-secondary)' }}>{message}</p>
        <div className="kv-modal-footer">
          <Button variant="secondary" onClick={onCancel} disabled={confirmLoading}>
            {resolvedCancelLabel}
          </Button>
          <Button
            variant={confirmVariant}
            onClick={onConfirm}
            loading={confirmLoading}
            disabled={confirmDisabled || confirmLoading}
          >
            {resolvedConfirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmModal;
