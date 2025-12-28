const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);
const PORT = 3000;

// Güvenlik ve loglama için yardımcı fonksiyonlar
const logger = {
    info: (message, data = {}) => {
        console.log(`[INFO] ${new Date().toISOString()}: ${message}`, data);
    },
    error: (message, error = null) => {
        console.error(`[ERROR] ${new Date().toISOString()}: ${message}`, error);
    },
    warn: (message, data = {}) => {
        console.warn(`[WARN] ${new Date().toISOString()}: ${message}`, data);
    }
};

// Trie veri yapısı
class TrieNode {
    constructor() {
        this.children = {};
        this.isEndOfWord = false;
    }
}

class Trie {
    constructor() {
        this.root = new TrieNode();
    }

    insert(word) {
        let node = this.root;
        for (const char of word) {
            if (!node.children[char]) {
                node.children[char] = new TrieNode();
            }
            node = node.children[char];
        }
        node.isEndOfWord = true;
    }

    has(word) {
        let node = this.root;
        for (const char of word) {
            if (!node.children[char]) {
                return false;
            }
            node = node.children[char];
        }
        return node.isEndOfWord;
    }
}

// Rate limiting için basit bir sistem
const rateLimit = new Map();
const RATE_LIMIT_WINDOW = 60000; // 1 dakika
const RATE_LIMIT_MAX_REQUESTS = 100; // maksimum istek sayısı

function checkRateLimit(socketId) {
    const now = Date.now();
    const userRequests = rateLimit.get(socketId) || [];

    // Eski istekleri temizle
    const recentRequests = userRequests.filter(time => now - time < RATE_LIMIT_WINDOW);

    if (recentRequests.length >= RATE_LIMIT_MAX_REQUESTS) {
        return false;
    }

    recentRequests.push(now);
    rateLimit.set(socketId, recentRequests);
    return true;
}

// Input validation fonksiyonları
function validatePlayerName(name) {
    if (!name || typeof name !== 'string') {
        return { valid: false, error: 'Oyuncu adı geçerli bir string olmalıdır.' };
    }

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 15) {
        return { valid: false, error: 'Oyuncu adı 2-15 karakter arasında olmalıdır.' };
    }

    // Sadece Türkçe harfler, rakamlar ve boşluk
    const validPattern = /^[A-ZÇĞIİÖŞÜa-zçğıiöşü0-9\s]+$/;
    if (!validPattern.test(trimmedName)) {
        return { valid: false, error: 'Oyuncu adı sadece Türkçe harfler, rakamlar ve boşluk içerebilir.' };
    }

    return { valid: true, name: trimmedName };
}

function validateMoveTime(moveTime) {
    const time = parseInt(moveTime);
    if (isNaN(time) || time < 1 || time > 10) {
        return { valid: false, error: 'Hamle süresi 1-10 dakika arasında olmalıdır.' };
    }
    return { valid: true, time };
}

function validateTileData(tileData) {
    if (!tileData || typeof tileData !== 'object') {
        return { valid: false, error: 'Geçersiz harf verisi.' };
    }

    if (!tileData.letter || typeof tileData.letter !== 'string') {
        return { valid: false, error: 'Harf verisi eksik.' };
    }

    if (typeof tileData.value !== 'number' || tileData.value < 0) {
        return { valid: false, error: 'Geçersiz harf değeri.' };
    }

    return { valid: true };
}

function validateBoardPosition(row, col) {
    if (typeof row !== 'number' || typeof col !== 'number') {
        return { valid: false, error: 'Geçersiz tahta pozisyonu.' };
    }

    if (row < 0 || row >= 15 || col < 0 || col >= 15) {
        return { valid: false, error: 'Tahta sınırları dışında pozisyon.' };
    }

    return { valid: true };
}

function validateMoveData(moveData) {
    if (!moveData || !Array.isArray(moveData.tiles)) {
        return { valid: false, error: 'Geçersiz hamle verisi.' };
    }

    if (moveData.tiles.length === 0) {
        return { valid: false, error: 'En az bir harf oynanmalıdır.' };
    }

    if (moveData.tiles.length > 7) {
        return { valid: false, error: 'Maksimum 7 harf oynanabilir.' };
    }

    for (const tile of moveData.tiles) {
        const tileValidation = validateTileData(tile.tileData);
        if (!tileValidation.valid) {
            return tileValidation;
        }

        const positionValidation = validateBoardPosition(tile.row, tile.col);
        if (!positionValidation.valid) {
            return positionValidation;
        }

        if (tile.jokerChoice) {
            const jokerValidation = validateTileData(tile.jokerChoice);
            if (!jokerValidation.valid) {
                return { valid: false, error: 'Geçersiz joker seçimi.' };
            }
        }
    }

    return { valid: true };
}

// Sözlük yükleme işlemi (trie ile)
let dictionaryTrie = new Trie();
let dictionaryWordCount = 0;
try {
    const data = fs.readFileSync('tdk_kelimeler.txt', 'utf8');
    const words = data.split(/\r?\n/).map(word => word.trim().toLocaleUpperCase('tr-TR'));
    for (const word of words) {
        if (word.length > 0) {
            dictionaryTrie.insert(word);
            dictionaryWordCount++;
        }
    }
    logger.info(`Sözlük başarıyla trie'ye yüklendi. ${dictionaryWordCount} kelime bulundu.`);
} catch (err) {
    logger.error("Sözlük dosyası (tdk_kelimeler.txt) okunamadı!", err);
    process.exit(1);
}

// TEK LİSTE SİSTEMİ (İmla Kılavuzu Bazlı - 47,624 kelime hedef)
// tdk_anlamlar.json → Hem validation hem anlamlar
let tdkDictionary = {};
try {
    const tdkData = fs.readFileSync('tdk_anlamlar.json', 'utf8');
    tdkDictionary = JSON.parse(tdkData);
    logger.info(`📖 TDK Sözlük yüklendi: ${Object.keys(tdkDictionary).length} kelime (İmla Kılavuzu bazlı)`);
} catch (err) {
    logger.warn('TDK sözlük dosyası yüklenemedi.');
    tdkDictionary = {};
}

// Geriye uyumluluk için alias'lar
let meaningsDictionary = tdkDictionary;
let localDictionary = tdkDictionary;

// ========== ÇOKLU KELİME SÖZLÜKLERİ ==========
// test/tdk_coklu_kelimelerI.txt → Çoklu kelime listesi (validation)
let multiWordSet = new Set();
try {
    const multiWordData = fs.readFileSync('test/tdk_coklu_kelimelerI.txt', 'utf8');
    const lines = multiWordData.split(/\r?\n/).map(line => line.trim().toLocaleUpperCase('tr-TR')).filter(l => l.length > 0);
    lines.forEach(line => multiWordSet.add(line));
    logger.info(`📚 Çoklu kelime listesi yüklendi: ${multiWordSet.size} terim`);
} catch (err) {
    logger.warn('Çoklu kelime listesi (test/tdk_coklu_kelimelerI.txt) yüklenemedi.');
}

// test/tdk_cok_kelimeli_meanings.json → Çoklu kelime anlamları
let multiWordMeanings = {};
try {
    const multiMeaningsData = fs.readFileSync('test/tdk_cok_kelimeli_meanings.json', 'utf8');
    multiWordMeanings = JSON.parse(multiMeaningsData);
    logger.info(`📖 Çoklu kelime anlamları yüklendi: ${Object.keys(multiWordMeanings).length} terim`);
} catch (err) {
    logger.warn('Çoklu kelime anlamları (test/tdk_cok_kelimeli_meanings.json) yüklenemedi.');
    multiWordMeanings = {};
}

/**
 * TDK API yanıtını local sözlüğe kaydet (auto-cache)
 * @param {string} word - Kelime
 * @param {Array} tdkData - TDK API yanıtı
 */
function saveToLocalDictionary(word, tdkData) {
    try {
        if (!tdkData || tdkData.length === 0) return;

        const wordUpper = word.toLocaleUpperCase('tr-TR');

        // Anlamları çıkar
        const meanings = [];
        if (tdkData[0] && tdkData[0].anlamlarListe) {
            tdkData[0].anlamlarListe.forEach(item => {
                if (item.anlam) {
                    meanings.push(item.anlam);
                }
            });
        }

        // Anlamlı sözlüğe ekle/güncelle
        meaningsDictionary[wordUpper] = {
            anlamlar: meanings.length > 0 ? meanings : ["TDK'dan alınan kelime"]
        };

        // JSON dosyasına kaydet (async, blocking değil)
        fs.writeFile('tdk_anlamlar.json', JSON.stringify(meaningsDictionary, null, 2), 'utf8', (err) => {
            if (err) {
                logger.error(`Cache kaydetme hatası: ${wordUpper}`, err);
            } else {
                logger.info(`📝 Anlamlı sözlüğe kaydedildi: ${wordUpper} (${meanings.length} anlam)`);
            }
        });

    } catch (error) {
        logger.error('saveToLocalDictionary hatası:', error);
    }
}

// TDK API Endpoint - Sadece Yerel Sözlük Kullanımı
app.get('/api/tdk/:word', async (req, res) => {
    try {
        // Unicode normalize (NFC) - Türkçe karakterler için önemli!
        let word = req.params.word
            .normalize('NFC')  // Combining karakterleri birleştir
            .toLocaleUpperCase('tr-TR');

        // Türkçe düzleşmiş harfler normalizasyonu (Â→A, Î→İ, Û→U)
        word = word
            .replace(/Â/g, 'A')
            .replace(/Î/g, 'İ')
            .replace(/Û/g, 'U');

        if (!word || word.length > 50) {
            return res.status(400).json({ error: 'Geçersiz kelime' });
        }

        // Yerel anlamlı sözlükte var mı?
        if (meaningsDictionary[word]) {
            logger.info(`📖 Yerel sözlükten bulundu: ${word}`);

            const localResponse = [{
                madde: word.toLowerCase(),
                anlamlarListe: meaningsDictionary[word].anlamlar.map((anlam, index) => ({
                    anlam: anlam,
                    sira: (index + 1).toString()
                }))
            }];

            return res.json(localResponse);
        }

        // Yerel sözlükte bulunamadı
        logger.info(`❌ Yerel sözlükte bulunamadı: ${word}`);
        return res.status(404).json({
            error: 'Kelime yerel sözlükte bulunamadı',
            word: word,
            info: 'Bu kelime tdk_anlamlar.json dosyasında mevcut değil.'
        });

    } catch (error) {
        logger.error('TDK endpoint hatası', error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Sunucu hatası' });
        }
    }
});

// Kelime geçerliliği kontrolü (tdk_kelimeler.txt'de var mı?)
app.get('/api/validate/:word', (req, res) => {
    try {
        let word = req.params.word
            .normalize('NFC')
            .toLocaleUpperCase('tr-TR')
            .replace(/Â/g, 'A')
            .replace(/Î/g, 'İ')
            .replace(/Û/g, 'U');

        if (!word || word.length > 50) {
            return res.status(400).json({ error: 'Geçersiz kelime' });
        }

        const isValid = dictionaryTrie.has(word);
        const hasMeaning = !!meaningsDictionary[word];

        res.json({
            word: word,
            isValid: isValid,           // tdk_kelimeler.txt'de var mı?
            hasMeaning: hasMeaning,     // tdk_anlamlar.json'da var mı?
            message: isValid ? 'Kelime geçerli ✓' : 'Kelime listede yok ✗'
        });

    } catch (error) {
        logger.error('Validate endpoint hatası', error);
        res.status(500).json({ error: 'Sunucu hatası' });
    }
});

// ========== ÇOKLU KELİME API ENDPOINTS ==========
// Çoklu kelime geçerliliği kontrolü (coklu_kelimelerI.txt'de var mı?)
app.get('/api/multiword/validate/:term', (req, res) => {
    try {
        let term = req.params.term
            .normalize('NFC')
            .toLocaleUpperCase('tr-TR')
            .replace(/Â/g, 'A')
            .replace(/Î/g, 'İ')
            .replace(/Û/g, 'U');

        if (!term || term.length > 100) {
            return res.status(400).json({ error: 'Geçersiz terim' });
        }

        const isValid = multiWordSet.has(term);
        const hasMeaning = !!multiWordMeanings[term];

        res.json({
            term: term,
            isValid: isValid,           // coklu_kelimelerI.txt'de var mı?
            hasMeaning: hasMeaning,     // tdk_cok_kelimeli_meanings.json'da var mı?
            message: isValid ? 'Terim geçerli ✓' : 'Terim listede yok ✗'
        });

    } catch (error) {
        logger.error('Multiword validate endpoint hatası', error);
        res.status(500).json({ error: 'Sunucu hatası' });
    }
});

// Çoklu kelime anlamı getir (tdk_cok_kelimeli_meanings.json'dan)
app.get('/api/multiword/meaning/:term', (req, res) => {
    try {
        let term = req.params.term
            .normalize('NFC')
            .toLocaleUpperCase('tr-TR')
            .replace(/Â/g, 'A')
            .replace(/Î/g, 'İ')
            .replace(/Û/g, 'U');

        if (!term || term.length > 100) {
            return res.status(400).json({ error: 'Geçersiz terim' });
        }

        if (multiWordMeanings[term]) {
            logger.info(`📖 Çoklu kelime bulundu: ${term}`);

            const response = [{
                madde: term,
                anlamlarListe: multiWordMeanings[term].anlamlar.map((anlam, index) => ({
                    anlam: anlam,
                    sira: (index + 1).toString()
                }))
            }];

            return res.json(response);
        }

        logger.info(`❌ Çoklu kelime bulunamadı: ${term}`);
        return res.status(404).json({
            error: 'Terim sözlükte bulunamadı',
            term: term,
            info: 'Bu terim tdk_cok_kelimeli_meanings.json dosyasında mevcut değil.'
        });

    } catch (error) {
        logger.error('Multiword meaning endpoint hatası', error);
        res.status(500).json({ error: 'Sunucu hatası' });
    }
});

app.use(express.static(__dirname));

const TILE_DISTRIBUTION = [{ letter: 'A', value: 1, count: 12 }, { letter: 'B', value: 2, count: 2 }, { letter: 'C', value: 3, count: 2 }, { letter: 'Ç', value: 3, count: 2 }, { letter: 'D', value: 3, count: 2 }, { letter: 'E', value: 1, count: 8 }, { letter: 'F', value: 8, count: 1 }, { letter: 'G', value: 4, count: 1 }, { letter: 'Ğ', value: 9, count: 1 }, { letter: 'H', value: 6, count: 1 }, { letter: 'I', value: 3, count: 4 }, { letter: 'İ', value: 1, count: 7 }, { letter: 'J', value: 9, count: 1 }, { letter: 'K', value: 1, count: 7 }, { letter: 'L', value: 1, count: 7 }, { letter: 'M', value: 3, count: 4 }, { letter: 'N', value: 2, count: 5 }, { letter: 'O', value: 2, count: 3 }, { letter: 'Ö', value: 6, count: 1 }, { letter: 'P', value: 6, count: 1 }, { letter: 'R', value: 1, count: 6 }, { letter: 'S', value: 3, count: 3 }, { letter: 'Ş', value: 5, count: 2 }, { letter: 'T', value: 1, count: 5 }, { letter: 'U', value: 3, count: 3 }, { letter: 'Ü', value: 3, count: 2 }, { letter: 'V', value: 8, count: 1 }, { letter: 'Y', value: 3, count: 2 }, { letter: 'Z', value: 4, count: 2 }, { letter: 'Joker', value: 0, count: 2 }];
const BOARD_LAYOUT = [['3W', '', '', '2L', '', '', '', '3W', '', '', '', '2L', '', '', '3W'], ['', '2W', '', '', '', '3L', '', '', '', '3L', '', '', '', '2W', ''], ['', '', '2W', '', '', '', '2L', '', '2L', '', '', '', '2W', '', ''], ['2L', '', '', '2W', '', '', '', '2L', '', '', '', '2W', '', '', '2L'], ['', '', '', '', '2W', '', '', '', '', '', '2W', '', '', '', ''], ['', '3L', '', '', '', '3L', '', '', '', '3L', '', '', '', '3L', ''], ['', '', '2L', '', '', '', '2L', '', '2L', '', '', '', '2L', '', ''], ['3W', '', '', '2L', '', '', '', 'STAR', '', '', '', '2L', '', '', '3W'], ['', '', '2L', '', '', '', '2L', '', '2L', '', '', '', '2L', '', ''], ['', '3L', '', '', '', '3L', '', '', '', '3L', '', '', '', '3L', ''], ['', '', '', '', '2W', '', '', '', '', '', '2W', '', '', '', ''], ['2L', '', '', '2W', '', '', '', '2L', '', '', '', '2W', '', '', '2L'], ['', '', '2W', '', '', '', '2L', '', '2L', '', '', '', '2W', '', ''], ['', '2W', '', '', '', '3L', '', '', '', '3L', '', '', '', '2W', ''], ['3W', '', '', '2L', '', '', '', '3W', '', '', '', '2L', '', '', '3W']];

let gameState;
let timerInterval = null;
let lobbySettings = { moveTime: '2 Dakika' };

// Grace period for disconnected players (30 seconds)
const DISCONNECT_GRACE_PERIOD = 30000;
// Track temporarily disconnected players: Map<playerName, { player, disconnectedAt, timeoutId }>
const disconnectedPlayers = new Map();

function resetGameState() { if (timerInterval) { clearInterval(timerInterval); timerInterval = null; } gameState = { players: [], gameStarted: false, turnCount: 0, tileBag: [], board: Array(15).fill(null).map(() => Array(15).fill(null)), currentPlayerIndex: 0, temporaryTiles: [], moveTimeLimit: 120, remainingTime: 120, isPaused: false, consecutivePasses: 0 }; lobbySettings = { moveTime: '2 Dakika' }; }
function initializeTileBag() { const bag = []; TILE_DISTRIBUTION.forEach(tileInfo => { for (let i = 0; i < tileInfo.count; i++) { bag.push({ letter: tileInfo.letter, value: tileInfo.value }); } }); for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[bag[i], bag[j]] = [bag[j], bag[i]]; } return bag; }
function getWordAt(row, col, direction, board) { let tiles = []; let word = ''; let startRow = row, startCol = col; if (direction === 'horizontal') { while (startCol > 0 && board[row][startCol - 1]) { startCol--; } let c = startCol; while (c < 15 && board[row][c]) { const currentTile = board[row][c]; const letter = currentTile.isJoker ? currentTile.chosenLetter : currentTile.letter; const value = currentTile.isJoker ? currentTile.chosenValue : currentTile.value; tiles.push({ letter, value, row, col: c }); word += letter; c++; } } else { while (startRow > 0 && board[startRow - 1][col]) { startRow--; } let r = startRow; while (r < 15 && board[r][col]) { const currentTile = board[r][col]; const letter = currentTile.isJoker ? currentTile.chosenLetter : currentTile.letter; const value = currentTile.isJoker ? currentTile.chosenValue : currentTile.value; tiles.push({ letter, value, row: r, col }); word += letter; r++; } } return { word, tiles }; }

function calculateMoveScore(playedTiles, board) {
    if (!playedTiles || playedTiles.length === 0) return { totalScore: 0, words: [] };
    const isFirstMoveOfGame = !board.flat().some(cell => cell);
    playedTiles.sort((a, b) => a.row === b.row ? a.col - b.col : a.row - b.row);
    const isHorizontal = playedTiles.length > 1 ? playedTiles.every(t => t.row === playedTiles[0].row) : true;
    const isVertical = playedTiles.length > 1 ? playedTiles.every(t => t.col === playedTiles[0].col) : true;
    if (!isHorizontal && !isVertical && playedTiles.length > 1) return { error: 'Harfler aynı hizada değil.' };
    const mainDirection = playedTiles.length === 1 ? 'horizontal' : (isHorizontal ? 'horizontal' : 'vertical');

    let allWordsToScore = [];
    let totalScore = 0;
    let connectsToExisting = false;
    if (isFirstMoveOfGame) {
        if (!playedTiles.some(t => t.row === 7 && t.col === 7)) { return { error: 'İlk hamle merkez kareyi (★) kapsamalıdır.' }; }
        connectsToExisting = true;
    }
    let tempBoard = board.map(arr => arr ? arr.slice() : Array(15).fill(null));
    playedTiles.forEach(t => {
        if (t.jokerChoice) { tempBoard[t.row][t.col] = { letter: t.jokerChoice.letter, value: t.jokerChoice.value, isJoker: true, chosenLetter: t.jokerChoice.letter, chosenValue: t.jokerChoice.value }; }
        else { tempBoard[t.row][t.col] = { letter: t.tileData.letter, value: t.tileData.value }; }
    });

    // Taşlar arası boşluk kontrolü (Continuity Check)
    // NOT: tempBoard oluşturulduktan SONRA kontrol yapılıyor ki hem yeni hem mevcut taşlar görülebilsin
    if (playedTiles.length > 1) {
        if (mainDirection === 'horizontal') {
            // Yatay yerleştirme: sütunlar arasında boşluk olmamalı (mevcut harfler sayılır)
            for (let i = 0; i < playedTiles.length - 1; i++) {
                const currentCol = playedTiles[i].col;
                const nextCol = playedTiles[i + 1].col;
                const row = playedTiles[i].row;

                // Aralarındaki tüm karelerde ya yeni harf ya da mevcut harf olmalı
                for (let c = currentCol + 1; c < nextCol; c++) {
                    if (!tempBoard[row][c]) {
                        return { error: 'Yerleştirilen taşlar arasında boşluk olamaz.' };
                    }
                }
            }
        } else {
            // Dikey yerleştirme: satırlar arasında boşluk olmamalı (mevcut harfler sayılır)
            for (let i = 0; i < playedTiles.length - 1; i++) {
                const currentRow = playedTiles[i].row;
                const nextRow = playedTiles[i + 1].row;
                const col = playedTiles[i].col;

                // Aralarındaki tüm karelerde ya yeni harf ya da mevcut harf olmalı
                for (let r = currentRow + 1; r < nextRow; r++) {
                    if (!tempBoard[r][col]) {
                        return { error: 'Yerleştirilen taşlar arasında boşluk olamaz.' };
                    }
                }
            }
        }
    }
    const mainWordInfo = getWordAt(playedTiles[0].row, playedTiles[0].col, mainDirection, tempBoard);
    if (mainWordInfo.word.length > 1) allWordsToScore.push(mainWordInfo);
    playedTiles.forEach(tile => {
        const crossDirection = mainDirection === 'horizontal' ? 'vertical' : 'horizontal';
        const crossWordInfo = getWordAt(tile.row, tile.col, crossDirection, tempBoard);
        if (crossWordInfo.word.length > 1) { if (!allWordsToScore.some(w => w.word === crossWordInfo.word)) { allWordsToScore.push(crossWordInfo); } }
        if (!connectsToExisting) { const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]]; for (const [dr, dc] of neighbors) { const r = tile.row + dr; const c = tile.col + dc; if (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c]) { connectsToExisting = true; break; } } }
    });
    if (playedTiles.length === 1 && !isFirstMoveOfGame && !connectsToExisting) { return { error: 'Tek harf, mevcut bir harfe dokunmalıdır.' }; }
    if (!isFirstMoveOfGame && !connectsToExisting) { return { error: 'Yeni kelime mevcut bir harfe dokunmalıdır.' }; }
    if (allWordsToScore.length === 0 && playedTiles.length > 1) { allWordsToScore.push(getWordAt(playedTiles[0].row, playedTiles[0].col, mainDirection, tempBoard)); }
    else if (allWordsToScore.length === 0 && playedTiles.length === 1) { return { error: 'Tek harf en az bir kelime oluşturmalıdır.' }; }
    for (const wordInfo of allWordsToScore) {
        const wordUpper = wordInfo.word.toLocaleUpperCase('tr-TR');
        const isValid = dictionaryTrie.has(wordUpper);
        logger.info(`📝 Kelime kontrolü: "${wordUpper}" -> ${isValid ? '✅ GEÇERLİ' : '❌ GEÇERSİZ'}`);
        if (!isValid) {
            return { error: `Geçersiz kelime: ${wordUpper}` };
        }
    }
    let scoredWords = [];
    for (const wordInfo of allWordsToScore) { let wordScore = 0; let wordMultiplier = 1; wordInfo.tiles.forEach(tileOnBoard => { let letterScore = tileOnBoard.value; const isNewTile = playedTiles.some(p => p.row === tileOnBoard.row && p.col === tileOnBoard.col); if (isNewTile) { const bonus = BOARD_LAYOUT[tileOnBoard.row][tileOnBoard.col]; if (bonus === '2L') letterScore *= 2; if (bonus === '3L') letterScore *= 3; if (bonus === '2W' || bonus === 'STAR') wordMultiplier *= 2; if (bonus === '3W') wordMultiplier *= 3; } wordScore += letterScore; }); wordScore *= wordMultiplier; totalScore += wordScore; scoredWords.push({ word: wordInfo.word, score: wordScore, tiles: wordInfo.tiles }); }
    if (playedTiles.length === 7) { totalScore += 50; }
    return { totalScore, words: scoredWords };
}

function passTurnDueToTime(player) {
    try {
        io.emit('newGameMessage', { message: `⏰ Süre doldu! ${player.name} pas geçti.`, type: 'warning' });
        gameState.consecutivePasses++;
        const oldPlayerIndex = gameState.currentPlayerIndex;
        gameState.currentPlayerIndex = (gameState.currentPlayerIndex + 1) % gameState.players.length;
        if (gameState.currentPlayerIndex < oldPlayerIndex && gameState.players.length > 1) {
            gameState.turnCount++;
        }
        gameState.temporaryTiles = [];
        if (checkForEndGame()) return;
        io.emit('updateGameState', gameState);
        startTurnTimer();

        logger.info('Süre doldu, oyuncu pas geçti', { playerName: player.name });
    } catch (error) {
        logger.error('Süre dolma işleminde hata oluştu', error);
    }
}

function startTurnTimer() {
    try {
        clearInterval(timerInterval);
        gameState.remainingTime = gameState.moveTimeLimit;
        gameState.isPaused = false;
        io.emit('timerTick', { remainingTime: gameState.remainingTime, isPaused: gameState.isPaused });

        // Bot sırası kontrolü
        const currentPlayer = gameState.players[gameState.currentPlayerIndex];
        if (currentPlayer && currentPlayer.isBot) {
            playBotTurn(currentPlayer);
        }

        timerInterval = setInterval(() => {
            try {
                if (!gameState.isPaused && gameState.gameStarted) {
                    gameState.remainingTime--;
                    io.emit('timerTick', { remainingTime: gameState.remainingTime, isPaused: gameState.isPaused });
                    if (gameState.remainingTime <= 0) {
                        clearInterval(timerInterval);
                        const currentPlayer = gameState.players[gameState.currentPlayerIndex];
                        if (currentPlayer) {
                            passTurnDueToTime(currentPlayer);
                        }
                    }
                }
            } catch (error) {
                logger.error('Timer tick işleminde hata oluştu', error);
                clearInterval(timerInterval);
            }
        }, 1000);
    } catch (error) {
        logger.error('Timer başlatılırken hata oluştu', error);
    }
}

// AI Logic
async function playBotTurn(botPlayer) {
    logger.info('Bot sırası başladı', { botName: botPlayer.name });

    // 10 saniye bekle (düşünme efekti)
    await new Promise(resolve => setTimeout(resolve, 10000));

    // Oyun bitmişse veya sıra değişmişse işlem yapma
    if (!gameState.gameStarted || gameState.players[gameState.currentPlayerIndex].id !== botPlayer.id) {
        return;
    }

    // Hamle bul
    const bestMove = findBestMove(botPlayer);

    if (bestMove) {
        const result = processMove(botPlayer, bestMove);
        if (!result.success) {
            logger.error('Bot geçersiz hamle yaptı!', { botName: botPlayer.name, error: result.message });
            processPass(botPlayer);
        }
    } else {
        logger.info('Bot hamle bulamadı, pas geçiyor', { botName: botPlayer.name });
        processPass(botPlayer);
    }
}

function findBestMove(botPlayer) {
    let bestMove = null;
    let maxScore = -1;
    const rack = botPlayer.tiles;
    const isFirstMove = !gameState.board.flat().some(c => c);

    // Yardımcı fonksiyon: Bulunan kelimeyi değerlendir
    const evaluateMove = (tiles) => {
        // Cross-word kontrolü ve puan hesaplama
        // calculateMoveScore zaten cross-word validasyonunu yapıyor
        const result = calculateMoveScore(tiles, gameState.board);
        if (!result.error) {
            if (result.totalScore > maxScore) {
                maxScore = result.totalScore;
                bestMove = { tiles };
            }
        }
    };

    // Yatay tarama
    for (let row = 0; row < 15; row++) {
        findMovesInLine(row, true, rack, isFirstMove, evaluateMove);
    }

    // Dikey tarama
    for (let col = 0; col < 15; col++) {
        findMovesInLine(col, false, rack, isFirstMove, evaluateMove);
    }

    return bestMove;
}

function findMovesInLine(lineIndex, isHorizontal, rack, isFirstMove, callback) {
    const lineLength = 15;

    // Rekürsif arama fonksiyonu
    function search(currentIndex, trieNode, currentRack, placedTiles, hasConnection, wordStart) {
        // Base case: Kelime bitti mi?
        if (trieNode.isEndOfWord) {
            // Kelime geçerli mi?
            // 1. En az bir yeni taş konulmalı (placedTiles içinde rackIndex olan var mı?)
            // 2. Bağlantı kuralı sağlanmalı (hasConnection true olmalı)
            // 3. İlk hamle ise merkez kareyi kapsamalı (bu hasConnection içinde kontrol edilebilir veya ayrı)

            const newTiles = placedTiles.filter(t => t.rackIndex !== undefined);
            if (newTiles.length > 0) {
                let isValid = false;
                if (isFirstMove) {
                    // İlk hamle merkez kareyi (7,7) kapsamalı
                    isValid = placedTiles.some(t => t.row === 7 && t.col === 7);
                } else {
                    isValid = hasConnection;
                }

                if (isValid) {
                    // Kelime bitti ama hemen sonrasında harf var mı? Varsa bu kelime geçersiz (çünkü bitişik harfle birleşip başka kelime olur)
                    let nextRow, nextCol;
                    if (isHorizontal) { nextRow = lineIndex; nextCol = currentIndex; }
                    else { nextRow = currentIndex; nextCol = lineIndex; }

                    if (currentIndex < 15 && gameState.board[nextRow][nextCol]) {
                        // Devamında harf var, bu noktada duramayız
                    } else {
                        // Geçerli aday
                        callback(newTiles);
                    }
                }
            }
        }

        // Board sınırları kontrolü
        if (currentIndex >= 15) return;

        let row, col;
        if (isHorizontal) { row = lineIndex; col = currentIndex; }
        else { row = currentIndex; col = lineIndex; }

        const boardTile = gameState.board[row][col];

        if (boardTile) {
            // Kare dolu, mevcut harfle devam et
            const letter = boardTile.isJoker ? boardTile.chosenLetter : boardTile.letter;
            if (trieNode.children[letter]) {
                // Mevcut harf trie'de var, devam et
                // hasConnection true olur çünkü mevcut taşa dokunduk
                search(currentIndex + 1, trieNode.children[letter], currentRack,
                    [...placedTiles, { ...boardTile, row, col }], true, wordStart);
            }
        } else {
            // Kare boş, eldeki harfleri dene

            // Optimizasyon: Eğer kelime henüz başlamadıysa (placedTiles boşsa)
            // ve bu kare bir "Anchor" değilse (yani bitişiğinde dolu kare yoksa ve (7,7) değilse)
            // ve önceki kare de boşsa... bu kontrolü basitleştirelim:
            // Sadece kelime başlangıç noktalarını sınırlandıralım.

            // Rack'teki benzersiz harfleri dene
            const triedLetters = new Set();

            for (let i = 0; i < currentRack.length; i++) {
                const tile = currentRack[i];
                const isJoker = tile.letter === 'Joker';

                // Joker ise A-Z tüm harfleri (trieNode.children'dakileri) dene
                if (isJoker) {
                    // Joker optimizasyonu: Sadece trie'de o anki düğümden gidebilecek harfleri dene
                    for (const jokerLetter in trieNode.children) {
                        // Joker için rackIndex'i sakla
                        const nextRack = [...currentRack];
                        nextRack.splice(i, 1);

                        const newTile = {
                            tileData: { letter: 'Joker', value: 0 },
                            row, col, rackIndex: i, // Orijinal rack index'i önemli değil, sadece yeni olduğunu belirtmek için
                            jokerChoice: { letter: jokerLetter, value: 0 } // Puan hesaplamada düzeltilir
                        };

                        // Cross-check: Bu kareye bu harfi koyarsak dikey/yatay çakışma olur mu?
                        // Basit cross-check: Eğer dikine komşu varsa, oluşan kelime sözlükte var mı?
                        if (checkCrossWord(row, col, jokerLetter, isHorizontal)) {
                            const newConnection = hasConnection || hasNeighbor(row, col);
                            search(currentIndex + 1, trieNode.children[jokerLetter], nextRack,
                                [...placedTiles, newTile], newConnection, wordStart);
                        }
                    }
                } else {
                    if (triedLetters.has(tile.letter)) continue;
                    triedLetters.add(tile.letter);

                    if (trieNode.children[tile.letter]) {
                        const nextRack = [...currentRack];
                        nextRack.splice(i, 1);

                        const newTile = {
                            tileData: tile,
                            row, col, rackIndex: i
                        };

                        if (checkCrossWord(row, col, tile.letter, isHorizontal)) {
                            const newConnection = hasConnection || hasNeighbor(row, col);
                            search(currentIndex + 1, trieNode.children[tile.letter], nextRack,
                                [...placedTiles, newTile], newConnection, wordStart);
                        }
                    }
                }
            }
        }
    }

    // Yardımcı: Komşu kontrolü (Connection check)
    function hasNeighbor(r, c) {
        const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        for (const [dr, dc] of neighbors) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < 15 && nc >= 0 && nc < 15 && gameState.board[nr][nc]) {
                return true;
            }
        }
        return false;
    }

    // Yardımcı: Cross-word validasyonu
    function checkCrossWord(r, c, letter, isHorizontal) {
        // Eğer yatay yerleştiriyorsak, dikey komşulara bak
        // Eğer dikey yerleştiriyorsak, yatay komşulara bak
        const dr = isHorizontal ? 1 : 0;
        const dc = isHorizontal ? 0 : 1;

        // Üst/Sol kontrol
        let p1 = isHorizontal ? r - 1 : c - 1;
        let hasPrev = false;
        if (p1 >= 0 && gameState.board[isHorizontal ? p1 : r][isHorizontal ? c : p1]) hasPrev = true;

        // Alt/Sağ kontrol
        let p2 = isHorizontal ? r + 1 : c + 1;
        let hasNext = false;
        if (p2 < 15 && gameState.board[isHorizontal ? p2 : r][isHorizontal ? c : p2]) hasNext = true;

        if (!hasPrev && !hasNext) return true; // Komşu yok, sorun yok

        // Kelimeyi oluştur
        let word = letter;
        let start = isHorizontal ? r : c;

        // Geriye git
        let curr = start - 1;
        while (curr >= 0) {
            const cell = gameState.board[isHorizontal ? curr : r][isHorizontal ? c : curr];
            if (!cell) break;
            const l = cell.isJoker ? cell.chosenLetter : cell.letter;
            word = l + word;
            curr--;
        }

        // İleriye git
        curr = start + 1;
        while (curr < 15) {
            const cell = gameState.board[isHorizontal ? curr : r][isHorizontal ? c : curr];
            if (!cell) break;
            const l = cell.isJoker ? cell.chosenLetter : cell.letter;
            word = word + l;
            curr++;
        }

        return dictionaryTrie.has(word);
    }

    // Aramayı başlat
    // Her kare başlangıç noktası olabilir, ancak optimizasyon için:
    // Sadece "Anchor" olan veya solunda harf olmayan karelerden başla
    for (let i = 0; i < 15; i++) {
        // Eğer bu karenin solu (veya yukarısı) doluysa, burası kelime başlangıcı olamaz (kelime daha geriden başlamıştır)
        // Ancak biz "findMovesInLine" içinde tüm satırı tarıyoruz.
        // Recursive search'i sadece kelime başı olabilecek yerlerden başlatmalıyız.

        let prevRow, prevCol;
        if (isHorizontal) { prevRow = lineIndex; prevCol = i - 1; }
        else { prevRow = i - 1; prevCol = lineIndex; }

        const isPrevFilled = (i > 0 && gameState.board[prevRow][prevCol]);

        if (!isPrevFilled) {
            search(i, dictionaryTrie.root, rack, [], false, i);
        }
    }
}

function processPass(player) {
    try {
        clearInterval(timerInterval);
        gameState.consecutivePasses++;
        if (checkForEndGame()) return;

        const oldPlayerIndex = gameState.currentPlayerIndex;
        gameState.currentPlayerIndex = (gameState.currentPlayerIndex + 1) % gameState.players.length;
        if (gameState.currentPlayerIndex < oldPlayerIndex && gameState.players.length > 1) {
            gameState.turnCount++;
        }

        gameState.temporaryTiles = [];
        io.emit('updateGameState', gameState);
        io.emit('newGameMessage', { message: `${player.name} pas geçti.`, type: 'info' });
        startTurnTimer();

        logger.info('Oyuncu pas geçti', { playerName: player.name });
        return { success: true };

    } catch (error) {
        logger.error('Pas geçme işleminde hata oluştu', error);
        return { success: false, error: error.message };
    }
}

function processMove(player, moveData) {
    try {
        // Move data validation
        const moveValidation = validateMoveData(moveData);
        if (!moveValidation.valid) {
            return { success: false, message: moveValidation.error };
        }

        const mutablePlayedTiles = JSON.parse(JSON.stringify(moveData.tiles));
        const indicesToRemove = [];

        for (const pTile of mutablePlayedTiles) {
            const letterToFind = pTile.jokerChoice ? 'Joker' : pTile.tileData.letter;
            let found = false;
            for (let i = 0; i < player.tiles.length; i++) {
                if (!indicesToRemove.includes(i) && player.tiles[i].letter === letterToFind) {
                    indicesToRemove.push(i);
                    found = true;
                    break;
                }
            }
            if (!found) {
                return { success: false, message: 'Geçersiz hamle! Elinizde olmayan taşı oynadınız.' };
            }
        }

        // Server-side Board Doluluğu Kontrolü
        for (const pTile of moveData.tiles) {
            if (gameState.board[pTile.row][pTile.col]) {
                return { success: false, message: 'Geçersiz hamle! Bu kare zaten dolu.' };
            }
        }

        const result = calculateMoveScore(moveData.tiles, gameState.board);
        if (result.error) {
            return { success: false, message: result.error };
        }

        clearInterval(timerInterval);
        player.score += result.totalScore;
        player.playedWords.push(...result.words);
        gameState.consecutivePasses = 0;

        moveData.tiles.forEach(tile => {
            if (tile.jokerChoice) {
                gameState.board[tile.row][tile.col] = {
                    isJoker: true,
                    chosenLetter: tile.jokerChoice.letter,
                    chosenValue: tile.jokerChoice.value
                };
            } else {
                gameState.board[tile.row][tile.col] = {
                    letter: tile.tileData.letter,
                    value: tile.tileData.value
                };
            }
        });

        indicesToRemove.sort((a, b) => b - a);
        indicesToRemove.forEach(index => {
            player.tiles.splice(index, 1);
        });

        const neededTiles = 7 - player.tiles.length;
        if (gameState.tileBag.length > 0) {
            const newTilesCount = Math.min(neededTiles, gameState.tileBag.length);
            player.tiles.push(...gameState.tileBag.splice(0, newTilesCount));
        }

        if (checkForEndGame()) return { success: true };

        const oldPlayerIndex = gameState.currentPlayerIndex;
        gameState.currentPlayerIndex = (gameState.currentPlayerIndex + 1) % gameState.players.length;
        if (gameState.currentPlayerIndex < oldPlayerIndex && gameState.players.length > 1) {
            gameState.turnCount++;
        }

        gameState.temporaryTiles = [];
        io.emit('updateGameState', gameState);
        io.emit('movePlayed', { moveDetails: result });

        let message = `✅ <span style="color: #f39c12; font-weight: bold;">${player.name}:</span> `;
        const wordDetails = result.words.map(w => `<span style="color: #2ecc71;">${w.word.toLocaleUpperCase('tr-TR')} (${w.score} P)</span>`).join(', ');
        message += wordDetails;
        if (result.words.length > 1 || result.totalScore > result.words[0]?.score) {
            message += ` <span style="color: #2ecc71;">= ${result.totalScore} P</span>`;
        }

        io.emit('newGameMessage', { message: message, type: 'success' });
        startTurnTimer();

        logger.info('Hamle oynandı', {
            playerName: player.name,
            score: result.totalScore,
            words: result.words.map(w => w.word)
        });

        return { success: true };

    } catch (error) {
        logger.error('Hamle işlenirken hata oluştu', error);
        return { success: false, message: 'Sunucu hatası oluştu.' };
    }
}

function endGame() {
    try {
        if (!gameState.gameStarted) return;

        clearInterval(timerInterval);
        gameState.gameStarted = false;
        let finisher = gameState.players.find(p => p.tiles.length === 0);
        let finisherName = finisher ? finisher.name : null;
        let pointsFromOpponents = 0;

        gameState.players.forEach(p => {
            p.finalScoreDetails = { subtotal: p.score };
            let remainingValue = 0;
            p.tiles.forEach(tile => {
                remainingValue += tile.letter === 'Joker' ? 10 : tile.value;
            });
            if (p !== finisher) {
                pointsFromOpponents += remainingValue;
            }
            if (!finisher) {
                p.score -= remainingValue;
            }
        });

        if (finisher) {
            finisher.score += pointsFromOpponents;
        }

        io.emit('gameOver', { finalPlayers: gameState.players, finisherName: finisherName });

        logger.info('Oyun sonlandı', {
            finisherName: finisherName,
            playerCount: gameState.players.length,
            finalScores: gameState.players.map(p => ({ name: p.name, score: p.score }))
        });
    } catch (error) {
        logger.error('Oyun sonlandırılırken hata oluştu', error);
    }
}

function checkForEndGame() {
    try {
        if (!gameState.gameStarted) return false;

        const isBagEmptyAndPlayerFinished = gameState.tileBag.length === 0 && gameState.players.some(p => p.tiles.length === 0);
        const allPlayersPassedTwice = gameState.consecutivePasses >= (gameState.players.length * 2);

        if (isBagEmptyAndPlayerFinished || allPlayersPassedTwice) {
            endGame();
            return true;
        }
        return false;
    } catch (error) {
        logger.error('Oyun sonu kontrolünde hata oluştu', error);
        return false;
    }
}

resetGameState();

function broadcastLobbyUpdate() {
    try {
        io.emit('updateLobby', { players: gameState.players, hostSettings: lobbySettings });
    } catch (error) {
        logger.error('Lobi güncellemesi gönderilirken hata oluştu', error);
    }
}

io.on('connection', (socket) => {
    logger.info('Yeni bağlantı', { socketId: socket.id });

    // BOARD_LAYOUT'u istemciye gönder
    socket.emit('boardLayout', BOARD_LAYOUT);

    try {
        socket.emit('updateLobby', { players: gameState.players, hostSettings: lobbySettings });
    } catch (error) {
        logger.error('Lobi bilgisi gönderilirken hata oluştu', error);
    }

    socket.on('joinGame', (data) => {
        try {
            // Rate limiting kontrolü
            if (!checkRateLimit(socket.id)) {
                logger.warn('Rate limit aşıldı', { socketId: socket.id });
                socket.emit('joinFailed', { message: 'Çok fazla istek gönderdiniz. Lütfen bekleyin.' });
                return;
            }

            // Input validation
            const nameValidation = validatePlayerName(data?.playerName);
            if (!nameValidation.valid) {
                logger.warn('Geçersiz oyuncu adı', { socketId: socket.id, playerName: data?.playerName });
                socket.emit('joinFailed', { message: nameValidation.error });
                return;
            }

            if (gameState.gameStarted) {
                socket.emit('joinFailed', { message: 'Oyun çoktan başladı, katılamazsınız.' });
                return;
            }

            if (gameState.players.find(p => p.name.toLocaleUpperCase('tr-TR') === nameValidation.name.toLocaleUpperCase('tr-TR'))) {
                socket.emit('joinFailed', { message: 'Bu oyuncu adı zaten alınmış.' });
                return;
            }

            if (gameState.players.length >= 4) {
                socket.emit('joinFailed', { message: 'Oyun dolu, 4 oyuncu zaten mevcut.' });
                return;
            }

            const isHost = gameState.players.length === 0;

            // Benzersiz zar atma: kullanılmamış zarlardan birini seç
            const usedRolls = gameState.players.map(p => p.roll);
            const availableRolls = [1, 2, 3, 4, 5, 6].filter(r => !usedRolls.includes(r));
            const roll = availableRolls.length > 0
                ? availableRolls[Math.floor(Math.random() * availableRolls.length)]
                : Math.floor(Math.random() * 6) + 1; // Fallback: 6'dan fazla oyuncu varsa

            const newPlayer = {
                id: socket.id,
                name: nameValidation.name,
                isHost: isHost,
                roll: roll,
                score: 0,
                tiles: [],
                playedWords: []
            };

            gameState.players.push(newPlayer);
            logger.info('Oyuncu oyuna katıldı', { playerName: newPlayer.name, socketId: socket.id });
            broadcastLobbyUpdate();

        } catch (error) {
            logger.error('Oyuna katılma işleminde hata oluştu', error);
            socket.emit('joinFailed', { message: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
        }
    });

    socket.on('addBot', () => {
        try {
            if (!checkRateLimit(socket.id)) return;

            const player = gameState.players.find(p => p.id === socket.id);
            if (!player || !player.isHost) {
                socket.emit('newGameMessage', { message: 'Sadece kurucu bot ekleyebilir.', type: 'error' });
                return;
            }

            if (gameState.gameStarted) {
                socket.emit('newGameMessage', { message: 'Oyun başladıktan sonra bot eklenemez.', type: 'error' });
                return;
            }

            if (gameState.players.length >= 4) {
                socket.emit('newGameMessage', { message: 'Oyun dolu, daha fazla oyuncu eklenemez.', type: 'error' });
                return;
            }

            const botNumber = gameState.players.filter(p => p.isBot).length + 1;
            const botName = `Bot ${botNumber}`;

            // Benzersiz zar atma: kullanılmamış zarlardan birini seç
            const usedRolls = gameState.players.map(p => p.roll);
            const availableRolls = [1, 2, 3, 4, 5, 6].filter(r => !usedRolls.includes(r));
            const botRoll = availableRolls.length > 0
                ? availableRolls[Math.floor(Math.random() * availableRolls.length)]
                : Math.floor(Math.random() * 6) + 1;

            const newBot = {
                id: `bot-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                name: botName,
                isHost: false,
                isBot: true,
                roll: botRoll,
                score: 0,
                tiles: [],
                playedWords: []
            };

            gameState.players.push(newBot);
            logger.info('Bot oyuna eklendi', { botName: newBot.name, addedBy: player.name });
            broadcastLobbyUpdate();

        } catch (error) {
            logger.error('Bot ekleme işleminde hata oluştu', error);
        }
    });

    // Rejoin handler - for players reconnecting after temporary disconnect
    socket.on('rejoinGame', (data) => {
        try {
            if (!checkRateLimit(socket.id)) return;

            const playerName = data?.playerName;
            if (!playerName) {
                socket.emit('rejoinFailed', { message: 'Oyuncu adı gerekli.' });
                return;
            }

            // Check if this player is in the disconnected players map
            const disconnectedData = disconnectedPlayers.get(playerName.toLocaleUpperCase('tr-TR'));

            if (disconnectedData) {
                // Player is in grace period - restore them
                clearTimeout(disconnectedData.timeoutId);
                disconnectedPlayers.delete(playerName.toLocaleUpperCase('tr-TR'));

                const player = disconnectedData.player;
                player.id = socket.id; // Update socket ID
                player.isDisconnected = false;

                // Re-add to game state if not already there
                const existingIndex = gameState.players.findIndex(p => p.name.toLocaleUpperCase('tr-TR') === playerName.toLocaleUpperCase('tr-TR'));
                if (existingIndex === -1) {
                    gameState.players.push(player);
                } else {
                    gameState.players[existingIndex] = player;
                }

                logger.info('Oyuncu yeniden bağlandı (grace period içinde)', { playerName: player.name, socketId: socket.id });

                socket.emit('rejoinSuccess', { message: 'Oyuna geri döndünüz!' });
                socket.emit('boardLayout', BOARD_LAYOUT);

                if (gameState.gameStarted) {
                    socket.emit('gameStarted', gameState);
                } else {
                    broadcastLobbyUpdate();
                }

                io.emit('updateGameState', gameState);
                io.emit('newGameMessage', { message: `${player.name} oyuna geri döndü!`, type: 'info' });

            } else {
                // Check if player is still in the active game
                const existingPlayer = gameState.players.find(p => p.name.toLocaleUpperCase('tr-TR') === playerName.toLocaleUpperCase('tr-TR'));

                if (existingPlayer && existingPlayer.id !== socket.id) {
                    // Player exists but with different socket ID - this is a stale connection
                    // Update their socket ID
                    existingPlayer.id = socket.id;
                    existingPlayer.isDisconnected = false;

                    logger.info('Oyuncu socket ID güncellendi', { playerName: existingPlayer.name, newSocketId: socket.id });

                    socket.emit('rejoinSuccess', { message: 'Oyuna geri döndünüz!' });
                    socket.emit('boardLayout', BOARD_LAYOUT);

                    if (gameState.gameStarted) {
                        socket.emit('gameStarted', gameState);
                    } else {
                        broadcastLobbyUpdate();
                    }

                    io.emit('updateGameState', gameState);
                } else if (!existingPlayer) {
                    socket.emit('rejoinFailed', { message: 'Oyun bulunamadı veya süreniz doldu.' });
                }
            }

        } catch (error) {
            logger.error('Rejoin işleminde hata oluştu', error);
            socket.emit('rejoinFailed', { message: 'Sunucu hatası oluştu.' });
        }
    });

    socket.on('hostSettingsChanged', (settings) => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            const player = gameState.players.find(p => p.id === socket.id);
            if (player && player.isHost) {
                if (settings.moveTime) {
                    const timeValidation = validateMoveTime(settings.moveTime);
                    if (!timeValidation.valid) {
                        logger.warn('Geçersiz hamle süresi', { socketId: socket.id, moveTime: settings.moveTime });
                        return;
                    }

                    lobbySettings.moveTime = settings.moveTime;
                    socket.broadcast.emit('hostSettingsUpdated', lobbySettings);
                    logger.info('Host ayarları güncellendi', { moveTime: settings.moveTime });
                }
            }
        } catch (error) {
            logger.error('Host ayarları güncellenirken hata oluştu', error);
        }
    });

    socket.on('startGame', (data) => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            const player = gameState.players.find(p => p.id === socket.id);
            if (player && player.isHost) {
                const timeValidation = validateMoveTime(data?.moveTime || 2);
                if (!timeValidation.valid) {
                    logger.warn('Geçersiz hamle süresi', { socketId: socket.id, moveTime: data?.moveTime });
                    return;
                }

                gameState.gameStarted = true;
                gameState.turnCount = 1;
                gameState.moveTimeLimit = timeValidation.time * 60;
                gameState.tileBag = initializeTileBag();
                gameState.board = Array(15).fill(null).map(() => Array(15).fill(null));
                gameState.players.sort((a, b) => b.roll - a.roll);
                gameState.currentPlayerIndex = 0;

                gameState.players.forEach(p => {
                    p.score = 0;
                    p.tiles = gameState.tileBag.splice(0, 7);
                    p.playedWords = [];
                });

                io.emit('gameStarted', gameState);
                startTurnTimer();
                logger.info('Oyun başlatıldı', { playerCount: gameState.players.length, moveTime: timeValidation.time });
            }
        } catch (error) {
            logger.error('Oyun başlatılırken hata oluştu', error);
        }
    });

    socket.on('playMove', (moveData) => {
        try {
            if (!checkRateLimit(socket.id)) return;

            const player = gameState.players.find(p => p.id === socket.id);
            if (!player || gameState.players[gameState.currentPlayerIndex].id !== socket.id) {
                socket.emit('newGameMessage', { message: 'Sıra sizde değil!', type: 'error' });
                return;
            }

            const result = processMove(player, moveData);
            if (!result.success) {
                socket.emit('newGameMessage', { message: result.message, type: 'error' });
            }

        } catch (error) {
            logger.error('Hamle oynanırken hata oluştu', error);
            socket.emit('newGameMessage', { message: 'Sunucu hatası oluştu.', type: 'error' });
        }
    });

    socket.on('passTurn', () => {
        try {
            if (!checkRateLimit(socket.id)) return;

            const player = gameState.players.find(p => p.id === socket.id);
            if (!player || gameState.players[gameState.currentPlayerIndex].id !== socket.id) {
                return;
            }

            processPass(player);

        } catch (error) {
            logger.error('Pas geçme işleminde hata oluştu', error);
        }
    });

    socket.on('exchangeTiles', (data) => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            const player = gameState.players.find(p => p.id === socket.id);
            if (!player || gameState.players[gameState.currentPlayerIndex].id !== socket.id) {
                socket.emit('newGameMessage', { message: 'Sıra sizde değil!', type: 'error' });
                return;
            }

            if (gameState.tileBag.length < data.indices.length) {
                socket.emit('newGameMessage', {
                    message: `Torbada yeterli harf yok! (Torba: ${gameState.tileBag.length}, İstek: ${data.indices.length})`,
                    type: 'error'
                });
                return;
            }

            if (!data.indices || !Array.isArray(data.indices) || data.indices.length === 0 || data.indices.length > 7) {
                logger.warn('Geçersiz harf değiştirme isteği', { socketId: socket.id, indices: data.indices });
                socket.emit('newGameMessage', { message: 'Geçersiz değiştirme isteği.', type: 'error' });
                return;
            }

            clearInterval(timerInterval);
            gameState.consecutivePasses++;
            const tilesToReturn = [];
            const sortedIndices = data.indices.sort((a, b) => b - a);

            for (const index of sortedIndices) {
                if (index < 0 || index >= player.tiles.length) {
                    logger.warn('Geçersiz harf indeksi', { socketId: socket.id, index, playerTileCount: player.tiles.length });
                    socket.emit('newGameMessage', { message: 'Geçersiz harf seçimi!', type: 'error' });
                    return;
                }
                tilesToReturn.push(player.tiles.splice(index, 1)[0]);
            }

            gameState.tileBag.push(...tilesToReturn);
            for (let i = gameState.tileBag.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [gameState.tileBag[i], gameState.tileBag[j]] = [gameState.tileBag[j], gameState.tileBag[i]];
            }

            const newTiles = gameState.tileBag.splice(0, tilesToReturn.length);
            player.tiles.push(...newTiles);

            if (checkForEndGame()) return;

            const oldPlayerIndex = gameState.currentPlayerIndex;
            gameState.currentPlayerIndex = (gameState.currentPlayerIndex + 1) % gameState.players.length;
            if (gameState.currentPlayerIndex < oldPlayerIndex && gameState.players.length > 1) {
                gameState.turnCount++;
            }

            gameState.temporaryTiles = [];
            io.emit('updateGameState', gameState);
            io.emit('newGameMessage', { message: `${player.name}, ${tilesToReturn.length} harf değiştirdi.`, type: 'info' });
            startTurnTimer();

            logger.info('Harf değiştirme işlemi', {
                playerName: player.name,
                exchangedCount: tilesToReturn.length
            });

        } catch (error) {
            logger.error('Harf değiştirme işleminde hata oluştu', error);
            socket.emit('newGameMessage', { message: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.', type: 'error' });
        }
    });

    socket.on('pauseTimer', () => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            const player = gameState.players.find(p => p.id === socket.id);
            if (player && player.isHost && gameState.gameStarted) {
                gameState.isPaused = true;
                io.emit('timerTick', { remainingTime: gameState.remainingTime, isPaused: gameState.isPaused });
                logger.info('Oyun duraklatıldı', { playerName: player.name });
            }
        } catch (error) {
            logger.error('Oyun duraklatılırken hata oluştu', error);
        }
    });

    socket.on('resumeTimer', () => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            const player = gameState.players.find(p => p.id === socket.id);
            if (player && player.isHost && gameState.gameStarted) {
                gameState.isPaused = false;
                io.emit('timerTick', { remainingTime: gameState.remainingTime, isPaused: gameState.isPaused });
                logger.info('Oyun devam ettirildi', { playerName: player.name });
            }
        } catch (error) {
            logger.error('Oyun devam ettirilirken hata oluştu', error);
        }
    });

    socket.on('placeTileTemporary', (data) => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            if (gameState.players[gameState.currentPlayerIndex]?.id !== socket.id) return;

            if (gameState.temporaryTiles.length > 0 && gameState.temporaryTiles[0].playerId !== socket.id) {
                gameState.temporaryTiles = [];
            }

            const tempTileData = { ...data, playerId: socket.id };
            gameState.temporaryTiles.push(tempTileData);
            io.emit('updateGameState', gameState);

        } catch (error) {
            logger.error('Geçici harf yerleştirme işleminde hata oluştu', error);
        }
    });

    socket.on('removeTileTemporary', (data) => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            gameState.temporaryTiles = gameState.temporaryTiles.filter(t => !(t.row === data.row && t.col === data.col));
            io.emit('updateGameState', gameState);

        } catch (error) {
            logger.error('Geçici harf kaldırma işleminde hata oluştu', error);
        }
    });

    socket.on('clearAllTemporary', () => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            if (gameState.temporaryTiles.length > 0 && gameState.temporaryTiles[0].playerId === socket.id) {
                gameState.temporaryTiles = [];
                io.emit('updateGameState', gameState);
            }

        } catch (error) {
            logger.error('Geçici harfleri temizleme işleminde hata oluştu', error);
        }
    });

    socket.on('requestPreviewUpdate', (data) => {
        try {
            if (!checkRateLimit(socket.id)) {
                return;
            }

            if (!gameState.gameStarted || !gameState.players.some(p => p.id === socket.id)) return;

            let currentTempTiles = gameState.temporaryTiles.filter(t => t.playerId === socket.id);
            let previewTiles = [...currentTempTiles];

            if (data.action === 'add') {
                previewTiles.push(data.tile);
            } else if (data.action === 'remove') {
                previewTiles = previewTiles.filter(t => !(t.row === data.row && t.col === data.col));
            } else if (data.action === 'clear') {
                previewTiles = [];
            }

            const result = calculateMoveScore(previewTiles, gameState.board);
            socket.emit('movePreviewed', result);

        } catch (error) {
            logger.error('Hamle önizleme işleminde hata oluştu', error);
        }
    });

    socket.on('disconnect', () => {
        try {
            const leavingPlayerIndex = gameState.players.findIndex(p => p.id === socket.id);

            if (leavingPlayerIndex === -1) {
                // Rate limit temizleme
                rateLimit.delete(socket.id);
                return;
            }

            const leavingPlayer = gameState.players[leavingPlayerIndex];

            // Clear any temporary tiles from this player
            if (gameState.temporaryTiles.some(t => t.playerId === socket.id)) {
                gameState.temporaryTiles = [];
            }

            // If game is in progress, use grace period instead of immediate removal
            if (gameState.gameStarted && !leavingPlayer.isBot) {
                // Mark player as disconnected but don't remove yet
                leavingPlayer.isDisconnected = true;
                leavingPlayer.disconnectedAt = Date.now();

                logger.info('Oyuncu geçici olarak bağlantısı koptu - grace period başladı', {
                    playerName: leavingPlayer.name,
                    gracePeriodMs: DISCONNECT_GRACE_PERIOD
                });

                // Notify other players
                io.emit('newGameMessage', {
                    message: `${leavingPlayer.name} bağlantısı koptu. Yeniden bağlanmasını bekliyor... (${DISCONNECT_GRACE_PERIOD / 1000}sn)`,
                    type: 'warning'
                });

                // Store player data for potential rejoin
                const timeoutId = setTimeout(() => {
                    // Grace period expired - permanently remove player
                    const playerStillDisconnected = gameState.players.find(
                        p => p.name === leavingPlayer.name && p.isDisconnected
                    );

                    if (playerStillDisconnected) {
                        const playerIndex = gameState.players.findIndex(p => p.name === leavingPlayer.name);

                        // Update currentPlayerIndex before removing
                        if (playerIndex < gameState.currentPlayerIndex) {
                            gameState.currentPlayerIndex--;
                        } else if (playerIndex === gameState.currentPlayerIndex) {
                            if (gameState.currentPlayerIndex >= gameState.players.length - 1) {
                                gameState.currentPlayerIndex = 0;
                            }
                        }

                        // Remove player
                        gameState.players = gameState.players.filter(p => p.name !== leavingPlayer.name);

                        // Check if game should end
                        if (gameState.players.length < 2 && gameState.gameStarted) {
                            clearInterval(timerInterval);
                            endGame();
                            logger.info('Oyun sonlandırıldı - yetersiz oyuncu (grace period sonrası)', {
                                leavingPlayerName: leavingPlayer.name
                            });
                            return;
                        }

                        // Sadece bot kaldıysa oyunu kapat
                        const humanPlayersGrace = gameState.players.filter(p => !p.isBot);
                        if (humanPlayersGrace.length === 0 && gameState.gameStarted) {
                            clearInterval(timerInterval);
                            resetGameState();
                            io.emit('resetToLobby');
                            logger.info('Oyun kapatıldı - sadece bot kaldı (grace period sonrası)');
                            return;
                        }

                        // Keep index in bounds
                        if (gameState.currentPlayerIndex >= gameState.players.length) {
                            gameState.currentPlayerIndex = 0;
                        }

                        startTurnTimer();
                        io.emit('updateGameState', gameState);
                        io.emit('newGameMessage', {
                            message: `${leavingPlayer.name} oyundan ayrıldı (bağlantı zaman aşımı).`,
                            type: 'info'
                        });

                        logger.info('Oyuncu kalıcı olarak ayrıldı (grace period doldu)', {
                            playerName: leavingPlayer.name,
                            remainingPlayers: gameState.players.length
                        });
                    }

                    disconnectedPlayers.delete(leavingPlayer.name.toLocaleUpperCase('tr-TR'));
                }, DISCONNECT_GRACE_PERIOD);

                // Store for potential rejoin
                disconnectedPlayers.set(leavingPlayer.name.toLocaleUpperCase('tr-TR'), {
                    player: leavingPlayer,
                    disconnectedAt: Date.now(),
                    timeoutId: timeoutId
                });

                io.emit('updateGameState', gameState);

            } else {
                // Game not started or bot - remove immediately (original logic)
                // Update currentPlayerIndex before removing
                if (gameState.gameStarted) {
                    if (leavingPlayerIndex < gameState.currentPlayerIndex) {
                        gameState.currentPlayerIndex--;
                    } else if (leavingPlayerIndex === gameState.currentPlayerIndex) {
                        if (gameState.currentPlayerIndex >= gameState.players.length - 1) {
                            gameState.currentPlayerIndex = 0;
                        }
                    }
                }

                // Remove player
                gameState.players = gameState.players.filter(p => p.id !== socket.id);

                if (gameState.players.length < 2 && gameState.gameStarted) {
                    clearInterval(timerInterval);
                    endGame();
                    logger.info('Oyun sonlandırıldı - yetersiz oyuncu', { leavingPlayerName: leavingPlayer?.name });
                    return;
                }

                if (gameState.gameStarted) {
                    if (gameState.currentPlayerIndex >= gameState.players.length) {
                        gameState.currentPlayerIndex = 0;
                    }

                    // Sadece bot kaldıysa oyunu kapat
                    const humanPlayers = gameState.players.filter(p => !p.isBot);
                    if (humanPlayers.length === 0) {
                        clearInterval(timerInterval);
                        resetGameState();
                        io.emit('resetToLobby');
                        logger.info('Oyun kapatıldı - sadece bot kaldı');
                        return;
                    }

                    startTurnTimer();
                } else {
                    // Sadece bot kaldıysa lobide de oyunu kapat
                    const humanPlayers = gameState.players.filter(p => !p.isBot);
                    if (humanPlayers.length === 0) {
                        resetGameState();
                        io.emit('resetToLobby');
                        logger.info('Lobi kapatıldı - sadece bot kaldı');
                        return;
                    }

                    // Host devri - BOT OLMAYAN ilk oyuncuya geçir
                    if (!gameState.players.some(p => p.isHost && !p.isBot)) {
                        const firstHuman = gameState.players.find(p => !p.isBot);
                        if (firstHuman) {
                            // Önce tüm host'ları kaldır
                            gameState.players.forEach(p => p.isHost = false);
                            firstHuman.isHost = true;
                            logger.info('Host devredildi', { newHost: firstHuman.name });
                        }
                    }
                }

                io.emit('updateGameState', gameState);
                if (!gameState.gameStarted) {
                    broadcastLobbyUpdate();
                }

                logger.info('Oyuncu ayrıldı', {
                    playerName: leavingPlayer?.name,
                    remainingPlayers: gameState.players.length
                });
            }

            // Rate limit temizleme
            rateLimit.delete(socket.id);

        } catch (error) {
            logger.error('Oyuncu ayrılma işleminde hata oluştu', error);
        }
    });

    // Yeni oyun başlat (host'tan gelen istek)
    socket.on('requestPlayAgain', () => {
        try {
            const player = gameState.players.find(p => p.id === socket.id);
            if (!player || !player.isHost) {
                socket.emit('newGameMessage', { message: 'Sadece kurucu yeni oyun başlatabilir.', type: 'error' });
                return;
            }

            logger.info('Yeni oyun istendi', { host: player.name });

            // Oyun durumunu sıfırla
            resetGameState();

            // Tüm istemcileri lobiye geri gönder
            io.emit('resetToLobby');
            io.emit('newGameMessage', { message: 'Yeni oyun için lobi açıldı!', type: 'info' });

        } catch (error) {
            logger.error('Yeni oyun isteğinde hata oluştu', error);
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    try {
        logger.info(`Sunucu http://localhost:${PORT} adresinde dinlemeye başladı.`);
        logger.info('Güvenlik özellikleri aktif:', {
            rateLimitEnabled: true,
            inputValidationEnabled: true,
            loggingEnabled: true
        });
    } catch (error) {
        logger.error('Sunucu başlatılırken hata oluştu', error);
        process.exit(1);
    }
});

// Graceful shutdown için process event handler'ları
process.on('SIGINT', () => {
    try {
        logger.info('Sunucu kapatılıyor...');
        clearInterval(timerInterval);
        server.close(() => {
            logger.info('Sunucu güvenli şekilde kapatıldı.');
            process.exit(0);
        });
    } catch (error) {
        logger.error('Sunucu kapatılırken hata oluştu', error);
        process.exit(1);
    }
});

process.on('uncaughtException', (error) => {
    logger.error('Yakalanmamış hata oluştu', error);
    process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
    logger.error('FATAL: İşlenmeyen Promise reddi - uygulama kapatılıyor', { reason, promise });
    process.exit(1);
});