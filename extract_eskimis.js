const fs = require('fs');

// Dosyayı oku
const data = JSON.parse(fs.readFileSync('./tdk_bigdata/tdk_sozluk_tamdata.json', 'utf8'));

const eskimisKelimeler = [];

data.forEach(madde => {
    if (madde.anlamlarListe) {
        madde.anlamlarListe.forEach(anlam => {
            if (anlam.ozelliklerListe) {
                anlam.ozelliklerListe.forEach(ozellik => {
                    if (ozellik.tam_adi && ozellik.tam_adi.toLowerCase().includes('eskimiş')) {
                        eskimisKelimeler.push({
                            madde: madde.madde,
                            anlam: anlam.anlam,
                            ozellik: ozellik.tam_adi
                        });
                    }
                });
            }
        });
    }
});

console.log(`Toplam ${eskimisKelimeler.length} adet "eskimiş" özelliğine sahip kelime bulundu:\n`);

eskimisKelimeler.forEach((item, index) => {
    console.log(`${index + 1}. ${item.madde}`);
    console.log(`   Anlam: ${item.anlam}`);
    console.log(`   Özellik: ${item.ozellik}\n`);
});

// Listeyi dosyaya da kaydet
fs.writeFileSync('./eskimis_kelimeler.txt', eskimisKelimeler.map((item, i) =>
    `${i + 1}. ${item.madde}\n   Anlam: ${item.anlam}\n   Özellik: ${item.ozellik}`
).join('\n\n'), 'utf8');

console.log('\nListe "eskimis_kelimeler.txt" dosyasına kaydedildi.');
