import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import type { PaperSize, ReceiptData, ShopSettings } from '../types';
import { formatMoney } from '../utils/format';
import { Button, Modal } from './UI';

export const ReceiptModal: React.FC<{
  open: boolean;
  receipt: ReceiptData | null;
  settings: ShopSettings;
  onClose: () => void;
}> = ({ open, receipt, settings, onClose }) => {
  const [paperSize, setPaperSize] = useState<PaperSize>(settings.paperSize || '80mm');

  React.useEffect(() => {
    setPaperSize(settings.paperSize || '80mm');
  }, [settings.paperSize, open]);

  if (!open || !receipt) return null;

  const sym = settings.currencySymbol || '৳';

  const typeLabel =
    receipt.type === 'sale'
      ? 'বিক্রয় রসিদ'
      : receipt.type === 'service'
        ? 'সার্ভিস রসিদ'
        : 'বকেয়া আদায় রসিদ';

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal open={open} title={`প্রিন্ট প্রিভিউ — ${typeLabel}`} onClose={onClose} maxWidth="max-w-2xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E6ECE8] no-print">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F2] rounded-lg">
            {(['58mm', '80mm', 'A4'] as PaperSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setPaperSize(sz)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  paperSize === sz ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53] hover:text-[#0F1F17]'
                }`}
              >
                {sz === 'A4' ? 'A4 পেপার' : `${sz} থার্মাল`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              বন্ধ করুন
            </Button>
            <Button variant="primary" size="sm" onClick={handlePrint}>
              <Printer className="w-4 h-4" />
              <span>প্রিন্ট করুন</span>
            </Button>
          </div>
        </div>

        {/* Printable Container */}
        <div className="flex justify-center bg-[#F6F9F7] p-4 rounded-lg border border-[#E0E8E3] overflow-x-auto">
          <div
            id="print-root"
            className={`bg-white text-black mx-auto border border-dashed border-[#CBD6CF] print:border-none ${
              paperSize === '58mm'
                ? 'receipt-paper-58mm w-[58mm] p-2.5 text-[11px]'
                : paperSize === '80mm'
                  ? 'receipt-paper-80mm w-[80mm] p-4 text-[12px]'
                  : 'receipt-paper-A4 w-full max-w-[190mm] p-8 text-[13px]'
            }`}
          >
            {/* Shop Header */}
            <div className="text-center border-b border-dashed border-black/40 pb-2.5 mb-2.5">
              {settings.logo && (
                <img
                  src={settings.logo}
                  alt={settings.shopName}
                  className="w-10 h-10 object-contain mx-auto mb-1 rounded"
                />
              )}
              <h1 className={`font-bold text-black ${paperSize === 'A4' ? 'text-2xl' : paperSize === '80mm' ? 'text-base' : 'text-sm'}`}>
                {settings.shopName}
              </h1>
              <p className="text-black/80">{settings.subtitle}</p>
              {settings.address && <p className="text-black/75 mt-0.5">{settings.address}</p>}
              {settings.phone && <p className="text-black/80 tabular-nums">মোবাইল: {settings.phone}</p>}
              <p className="font-semibold mt-1.5 pt-1 border-t border-dotted border-black/30">{typeLabel}</p>
            </div>

            {/* Meta Info */}
            <div className="space-y-0.5 border-b border-dashed border-black/40 pb-2 mb-2 text-black/90">
              <div className="flex justify-between gap-2">
                <span>রসিদ নং:</span>
                <span className="font-mono font-semibold tabular-nums">{receipt.receiptNo}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>তারিখ ও সময়:</span>
                <span className="tabular-nums text-right">{receipt.dateTime}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>কাস্টমার:</span>
                <span className="font-medium text-right">{receipt.customerName}</span>
              </div>
              {receipt.customerMobile && (
                <div className="flex justify-between gap-2">
                  <span>মোবাইল:</span>
                  <span className="tabular-nums">{receipt.customerMobile}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span>পেমেন্ট মাধ্যম:</span>
                <span>{receipt.paymentMethod}</span>
              </div>
            </div>

            {/* Items Table */}
            {receipt.items.length > 0 && (
              <table className="w-full border-collapse border-b border-dashed border-black/40 mb-2">
                <thead>
                  <tr className="border-b border-black/30 text-left">
                    <th className="py-1 font-semibold">বিবরণ</th>
                    <th className="py-1 text-center font-semibold">পরিমাণ</th>
                    <th className="py-1 text-right font-semibold">দর</th>
                    <th className="py-1 text-right font-semibold">মোট</th>
                  </tr>
                </thead>
                <tbody>
                  {receipt.items.map((item, idx) => (
                    <tr key={idx} className="border-b border-dotted border-black/15 last:border-none">
                      <td className="py-1 pr-1 break-words">{item.name}</td>
                      <td className="py-1 text-center tabular-nums whitespace-nowrap">
                        {item.quantity} {paperSize === 'A4' ? item.unit : ''}
                      </td>
                      <td className="py-1 text-right tabular-nums whitespace-nowrap">
                        {formatMoney(item.unitPrice, sym)}
                      </td>
                      <td className="py-1 text-right font-medium tabular-nums whitespace-nowrap">
                        {formatMoney(item.total, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* Totals */}
            <div className="space-y-1 border-b border-dashed border-black/40 pb-2 mb-2.5">
              {receipt.type === 'due_collection' ? (
                <>
                  <div className="flex justify-between">
                    <span>পূর্ববর্তী বকেয়া:</span>
                    <span className="tabular-nums">{formatMoney(receipt.previousDue ?? 0, sym)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>জমা / আদায়:</span>
                    <span className="tabular-nums">{formatMoney(receipt.paidAmount, sym)}</span>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <span>অবশিষ্ট বকেয়া:</span>
                    <span className="tabular-nums">{formatMoney(receipt.dueAmount, sym)}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span>উপমোট:</span>
                    <span className="tabular-nums">{formatMoney(receipt.subtotal, sym)}</span>
                  </div>
                  {receipt.discount > 0 && (
                    <div className="flex justify-between">
                      <span>ডিসকাউন্ট:</span>
                      <span className="tabular-nums">- {formatMoney(receipt.discount, sym)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-black pt-0.5 border-t border-dotted border-black/30">
                    <span>সর্বমোট বিল:</span>
                    <span className="tabular-nums">{formatMoney(receipt.total, sym)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>পরিশোধিত:</span>
                    <span className="tabular-nums">{formatMoney(receipt.paidAmount, sym)}</span>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <span>বাকি / বকেয়া:</span>
                    <span className="tabular-nums">{formatMoney(receipt.dueAmount, sym)}</span>
                  </div>
                </>
              )}
            </div>

            {receipt.note && (
              <p className="text-center text-black/80 italic mb-2">নোট: {receipt.note}</p>
            )}

            {/* Footer */}
            <div className="text-center pt-1">
              <p className="font-medium text-black/90">{settings.receiptFooter}</p>
              <p className="text-[10px] text-black/60 mt-1.5">সফটওয়্যার: আল খায়ের ডিজিটাল প্রিন্ট</p>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
