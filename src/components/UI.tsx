import React from 'react';
import { X, AlertTriangle, CheckCircle2, Info, AlertCircle, Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
    size?: 'sm' | 'md' | 'lg';
  }
> = ({ variant = 'primary', size = 'md', className = '', ...props }) => {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5132]/40 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer';
  const variants = {
    primary: 'bg-[#0F5132] text-white hover:bg-[#0A3A24]',
    secondary: 'bg-white text-[#0F1F17] border border-[#D4DDD7] hover:bg-[#F1F5F2]',
    danger: 'bg-[#B91C1C] text-white hover:bg-[#991B1B]',
    ghost: 'text-[#4B5E53] hover:bg-[#EEF3F0] hover:text-[#0F1F17]',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs min-h-[34px]',
    md: 'px-4 py-2 text-sm min-h-[40px]',
    lg: 'px-5 py-2.5 text-base min-h-[46px]',
  };
  return <button className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...props} />;
};

export const Field: React.FC<{
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, required, hint, children }) => (
  <label className="block space-y-1.5">
    <span className="block text-sm font-medium text-[#1D3126]">
      {label}
      {required && <span className="text-[#B91C1C] ml-1">*</span>}
    </span>
    {children}
    {hint && <span className="block text-xs text-[#5C6F64]">{hint}</span>}
  </label>
);

export const inputCls =
  'w-full rounded-lg border border-[#CFD9D2] bg-white px-3 py-2 text-sm text-[#0F1F17] placeholder:text-[#7E9085] focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15 min-h-[40px]';

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({ open, title, onClose, maxWidth = 'max-w-xl', children }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`relative w-full ${maxWidth} bg-white rounded-xl border border-[#DCE4DF] shadow-xl max-h-[92vh] flex flex-col overflow-hidden my-auto`}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#E6ECE8] shrink-0">
          <h3 className="text-lg font-semibold text-[#0F1F17] truncate">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 rounded-lg text-[#4B5E53] hover:bg-[#EEF3F0] hover:text-[#0F1F17] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, title, message, confirmLabel = 'নিশ্চিত করুন', danger = true, onConfirm, onCancel }) => {
  if (!open) return null;
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth="max-w-md">
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className={`w-6 h-6 shrink-0 mt-0.5 ${danger ? 'text-[#B91C1C]' : 'text-[#B45309]'}`} />
          <p className="text-sm text-[#2F4338] leading-relaxed">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onCancel}>
            বাতিল
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  text: string;
}

export const ToastContainer: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-20 md:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] no-print">
      {toasts.map((t) => {
        const icon =
          t.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
          ) : t.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0" />
          ) : t.type === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#0F5132] shrink-0" />
          );
        const cls =
          t.type === 'success'
            ? 'border-[#BBDFC7] bg-[#F4FBF6] text-[#114223]'
            : t.type === 'error'
              ? 'border-[#F2C3C3] bg-[#FEF4F4] text-[#7A1818]'
              : t.type === 'warning'
                ? 'border-[#F3DFB3] bg-[#FFFBEB] text-[#7B4308]'
                : 'border-[#CFE0D6] bg-white text-[#0F1F17]';
        return (
          <div
            key={t.id}
            className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border shadow-md text-sm ${cls}`}
          >
            <div className="mt-0.5">{icon}</div>
            <span className="flex-1 leading-snug">{t.text}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="বন্ধ করুন"
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="py-12 px-4 text-center space-y-3 bg-white border border-dashed border-[#CFD9D2] rounded-xl">
    <p className="text-base font-semibold text-[#1D3126]">{title}</p>
    <p className="text-sm text-[#5A6D62] max-w-md mx-auto">{description}</p>
    {action && <div className="pt-2 flex justify-center">{action}</div>}
  </div>
);

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
    <div className="min-w-0">
      <h2 className="text-xl sm:text-2xl font-bold text-[#0F1F17] leading-tight">{title}</h2>
      {subtitle && <p className="text-sm text-[#4B5E53] mt-0.5">{subtitle}</p>}
    </div>
    {actions && <div className="flex items-center flex-wrap gap-2 shrink-0">{actions}</div>}
  </div>
);

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = React.useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <Button variant="secondary" size={compact ? 'sm' : 'md'} onClick={install}>
        <Download className="w-4 h-4 text-[#0F5132]" />
        <span>অ্যাপ ইনস্টল করুন</span>
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button variant="secondary" size={compact ? 'sm' : 'md'} onClick={() => setShowIOSGuide(true)}>
          <Download className="w-4 h-4 text-[#0F5132]" />
          <span>আইফোনে ইনস্টল</span>
        </Button>
        <Modal open={showIOSGuide} title="iPhone / iPad-এ ইনস্টল নির্দেশিকা" onClose={() => setShowIOSGuide(false)} maxWidth="max-w-sm">
          <div className="space-y-3 text-sm text-[#2F4338]">
            <p>১. Safari ব্রাউজারের নিচে <strong>Share</strong> আইকনে ট্যাপ করুন।</p>
            <p>২. নিচে স্ক্রল করে <strong>Add to Home Screen</strong> নির্বাচন করুন।</p>
            <p>৩. উপরের <strong>Add</strong> বোতামে ট্যাপ করলেই অ্যাপটি হোম স্ক্রিনে যুক্ত হবে।</p>
            <div className="pt-2 flex justify-end">
              <Button variant="primary" onClick={() => setShowIOSGuide(false)}>
                ঠিক আছে
              </Button>
            </div>
          </div>
        </Modal>
      </>
    );
  }

  return null;
};
