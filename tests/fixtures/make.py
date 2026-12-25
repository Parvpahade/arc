"""Makes the PDF fixtures. Every person, shop and number is invented. Run: python3 tests/fixtures/make.py (locked.xlsx was saved once from LibreOffice with the password demo1234)."""
import os
from reportlab.pdfgen import canvas
from reportlab.lib import pdfencrypt
from reportlab.lib.utils import ImageReader
from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter
D = os.path.dirname(os.path.abspath(__file__)); P = lambda n: os.path.join(D, n)
ROWS = [('01/12/26', ['UPI-CHAI POINT-CHAI@YBL-100200200001-UPI'], '20.00', '', '4,980.00'),
        ('02/12/26', ['UPI-ZEPTO MARKETPLACE PRIVATE', 'LIMITED-ZEPTO@YBL-100200200002-UPI'], '349.50', '', '4,630.50'),
        ('03/12/26', ['NEFT CR-CITI0000001-ACME DEMO INC'], '', '12,000.00', '16,630.50'),
        ('05/12/26', ['ATW-512345XXXXXX1234-S1ANMU01-DEMO CITY'], '2,000.00', '', '14,630.50')]
def bank(path, enc=None, rows=ROWS):
    c = canvas.Canvas(path, invariant=1, encrypt=enc); c.setFont('Helvetica', 9)
    for i, t in enumerate(['DEMO BANK', 'Account holder: TEST PERSON', 'Address: 12 SAMPLE ROAD, DEMO CITY']): c.drawString(40, 800 - i * 12, t)
    y = 740
    for x, t in [(40, 'Date'), (100, 'Narration'), (350, 'Withdrawal Amt.'), (430, 'Deposit Amt.'), (510, 'Closing Balance')]: c.drawString(x, y, t)
    for d, desc, out, inn, bal in rows:
        y -= 14
        if y < 60: c.drawString(260, 30, 'Page 1 of 2'); c.showPage(); c.setFont('Helvetica', 9); y = 780
        c.drawString(40, y, d); c.drawString(100, y, desc[0])
        if out: c.drawRightString(410, y, out)
        if inn: c.drawRightString(490, y, inn)
        c.drawRightString(570, y, bal)
        for more in desc[1:]: y -= 11; c.drawString(100, y, more)
    c.drawString(40, y - 30, 'STATEMENT SUMMARY'); c.save()
bank(P('bank.pdf')); bank(P('locked-rc4.pdf'), pdfencrypt.StandardEncryption('demo1234', 'owner', strength=128))
b = 100000; many = []
for i in range(120): b -= 25; many.append((f'{i % 28 + 1:02d}/{i // 28 + 7:02d}/26', [f'UPI-DEMO SHOP {i}-SHOP@YBL-{200000000000 + i}-UPI'], '25.00', '', f'{b:,.2f}'))
bank(P('many-pages.pdf'), rows=many)
w = PdfWriter(clone_from=PdfReader(P('bank.pdf'))); w.encrypt('demo1234', algorithm='AES-256'); w.write(P('locked-aes.pdf'))
c = canvas.Canvas(P('card.pdf'), invariant=1); c.setFont('Helvetica', 9); c.drawString(40, 800, 'DEMO CREDIT CARD STATEMENT')
for x, t in [(40, 'Date'), (120, 'Transaction Description'), (500, 'Amount (in Rs.)')]: c.drawString(x, 760, t)
for i, (d, t, usd, a) in enumerate([('10/12/2026', 'DEMO BOOKS MUMBAI', '', '1,299.00'), ('12/12/2026', 'SAMPLE CLOUD TOOLS', 'USD 20.00', '1,700.00'), ('15/12/2026', 'PAYMENT RECEIVED THANK YOU', '', '500.00 Cr')]):
    c.drawString(40, 740 - i * 14, d); c.drawString(120, 740 - i * 14, t); c.drawString(400, 740 - i * 14, usd); c.drawRightString(570, 740 - i * 14, a)
c.save()
im = Image.new('L', (400, 300), 255); ImageDraw.Draw(im).text((20, 20), '01/12/26 SCANNED ROW 20.00 4,980.00'); c = canvas.Canvas(P('scan.pdf'), invariant=1); c.drawImage(ImageReader(im), 50, 400); c.save()
