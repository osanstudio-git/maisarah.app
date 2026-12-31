import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, MessageCircle } from 'lucide-react';
import { Modal, plainButton, primaryButton, whatsAppButton } from './shared';
import { waLink } from '../../../utils/whatsapp';
import { clubUrl } from '../../../utils/site';

/** QR code and link that anyone can use to join the club */
export function ShareClubModal({ isAr, onClose }: { isAr: boolean; onClose: () => void }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const url = clubUrl();
  const [image, setImage] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(url, { width: 1200, margin: 2, errorCorrectionLevel: 'Q' }).then(setImage).catch(() => setImage(''));
  }, [url]);

  const message = L(
    `Join the Maisarah Business Club. It is free: tax updates, workshops and a membership card.\n${url}`,
    `انضم إلى نادي ميسرة للأعمال مجاناً: تحديثات ضريبية وورش عمل وبطاقة عضوية.\n${url}`,
  );

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal title={L('Invite to the club', 'دعوة إلى النادي')} subtitle={L('Scan or share to join free', 'امسح أو شارك للانضمام مجاناً')} onClose={onClose} isAr={isAr}>
      <div className="space-y-4 text-center">
        {image && <img src={image} alt="QR" className="mx-auto w-56 rounded-lg border border-gray-200" />}
        <p className="break-all rounded-lg bg-gray-50 px-3 py-2 font-mono text-xs text-gray-600" dir="ltr">{url}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <a href={waLink(null, message)} target="_blank" rel="noreferrer" className={whatsAppButton}>
            <MessageCircle size={15} /> {L('Share on WhatsApp', 'مشاركة بالواتساب')}
          </a>
          <button type="button" onClick={copy} className={plainButton}>
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? L('Copied', 'تم النسخ') : L('Copy link', 'نسخ الرابط')}
          </button>
          {image && (
            <a href={image} download="maisarah-business-club-qr.png" className={primaryButton}>
              <Download size={15} /> {L('Download QR', 'تنزيل الرمز')}
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}
