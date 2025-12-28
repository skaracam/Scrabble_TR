const socket = io();

const boardElement = document.getElementById('monitor-board');
const playersElement = document.getElementById('monitor-players');
const messagesElement = document.getElementById('monitor-messages');
const statsElement = document.getElementById('monitor-stats');
const timerElement = document.getElementById('monitor-timer');
const dictionaryElement = document.getElementById('monitor-dictionary');

// Sonuç modal elementleri
const resultsModal = document.getElementById('monitor-results-modal');
const winnerNameSpan = document.getElementById('monitor-winner-name');
const winnerScoreSpan = document.getElementById('monitor-winner-score');
const playerResultsDetails = document.getElementById('monitor-player-results-details');
const applauseSound = document.getElementById('applause-sound');
const pyroEffect = document.querySelector('.pyro');

let lastGameState = null;
let resultsModalTimeout = null;
let isGameOver = false; // Oyun bitimini takip etmek için

// Son onaylanan kelimeyi tutacak değişken
globalThis.lastApprovedWords = null;

// ========== TÜRKÇE SESLENDİRME (Web Speech API) ==========
let ttsEnabled = true; // Seslendirmeyi açık/kapalı yapmak için
let ttsVoice = null; // Türkçe ses

// Türkçe sesi bul ve ayarla
function initTurkishVoice() {
    const voices = speechSynthesis.getVoices();
    ttsVoice = voices.find(v => v.lang === 'tr-TR') ||
        voices.find(v => v.lang.startsWith('tr')) ||
        null;
    if (ttsVoice) {
        console.log('🔊 Türkçe ses bulundu:', ttsVoice.name);
    } else {
        console.warn('⚠️ Türkçe ses bulunamadı, varsayılan ses kullanılacak');
    }
}

// Voices yüklendiğinde çağır
if (speechSynthesis.onvoiceschanged !== undefined) {
    speechSynthesis.onvoiceschanged = initTurkishVoice;
}
initTurkishVoice(); // Hemen de dene

// İlk tıklamada seslendirmeyi aktif et (autoplay policy için)
let ttsActivated = false;
document.addEventListener('click', function activateTTS() {
    if (!ttsActivated) {
        // Sessiz bir ses çalarak seslendirmeyi aktif et
        const silentUtterance = new SpeechSynthesisUtterance('');
        silentUtterance.volume = 0;
        speechSynthesis.speak(silentUtterance);
        ttsActivated = true;
        console.log('🔊 Seslendirme aktif edildi');
    }
}, { once: false });

/**
 * Metni Türkçe olarak seslendir
 * @param {string} text - Seslendirilecek metin
 * @param {number} rate - Konuşma hızı (0.5-2, varsayılan 0.9)
 */
function speakTurkish(text, rate = 0.9) {
    if (!ttsEnabled || !text) return;

    // Önceki seslendirmeyi durdur
    speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'tr-TR';
    utterance.rate = rate;
    utterance.pitch = 1;
    utterance.volume = 1;

    if (ttsVoice) {
        utterance.voice = ttsVoice;
    }

    speechSynthesis.speak(utterance);
}

/**
 * Kelime ve anlamını seslendir
 * @param {string} word - Kelime
 * @param {string} meaning - Anlam (opsiyonel)
 */
function speakWordAndMeaning(word, meaning) {
    if (!ttsEnabled) return;

    let textToSpeak = word;
    if (meaning) {
        textToSpeak = `${word}. ${meaning}`;
    }

    console.log('🔊 Seslendiriliyor:', textToSpeak);
    speakTurkish(textToSpeak, 0.85);
}

/**
 * Tüm kelimeleri ve anlamlarını sırayla seslendir
 * @param {Array} wordsData - [{word: 'KELİME', meanings: ['anlam1', 'anlam2']}]
 */
function speakAllWords(wordsData) {
    if (!ttsEnabled || !wordsData || wordsData.length === 0) return;

    // Tüm kelimeleri ve anlamlarını birleştir
    let fullText = '';

    wordsData.forEach((item, index) => {
        fullText += item.word;

        if (item.meanings && item.meanings.length > 0) {
            fullText += '. ' + item.meanings.join('. ');
        }

        // Kelimeler arasında kısa duraklama için nokta ekle
        if (index < wordsData.length - 1) {
            fullText += '. ';
        }
    });

    console.log('🔊 Tüm kelimeler seslendiriliyor:', fullText);
    speakTurkish(fullText, 0.85);
}

/**
 * TTS açma/kapama
 */
function toggleTTS() {
    ttsEnabled = !ttsEnabled;
    const btn = document.getElementById('tts-toggle');
    if (btn) {
        btn.textContent = ttsEnabled ? '🔊' : '🔇';
        btn.title = ttsEnabled ? 'Seslendirme Açık' : 'Seslendirme Kapalı';
    }
    console.log('🔊 Seslendirme:', ttsEnabled ? 'AÇIK' : 'KAPALI');
}

/**
 * TTS test fonksiyonu
 */
function testTTS() {
    console.log('🎤 TTS Test başlıyor...');
    console.log('📋 Mevcut sesler:', speechSynthesis.getVoices().map(v => v.lang + ' - ' + v.name));

    // Önce sesleri yükle
    const voices = speechSynthesis.getVoices();
    const turkishVoice = voices.find(v => v.lang === 'tr-TR') ||
        voices.find(v => v.lang.startsWith('tr'));

    if (turkishVoice) {
        console.log('✅ Türkçe ses bulundu:', turkishVoice.name);
    } else {
        console.warn('⚠️ Türkçe ses yok, varsayılan kullanılacak');
    }

    const utterance = new SpeechSynthesisUtterance('Merhaba, bu bir test mesajıdır. Seslendirme çalışıyor.');
    utterance.lang = 'tr-TR';
    utterance.rate = 0.9;

    if (turkishVoice) {
        utterance.voice = turkishVoice;
    }

    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);

    console.log('🔊 Test mesajı gönderildi');
}

let BOARD_LAYOUT = null;

socket.on('boardLayout', (layout) => {
    BOARD_LAYOUT = layout;
    // BOARD_LAYOUT geldikten sonra tahta çizimini başlatabilirsin
    // örn: drawBoard();
});

// Sayfa yüklendiğinde modal'ı kesinlikle kapat
document.addEventListener('DOMContentLoaded', () => {
    if (resultsModal) {
        resultsModal.classList.add('hidden');
    }
    if (pyroEffect) {
        pyroEffect.classList.remove('active');
    }
});

function renderBoard(boardData, temporaryTiles = []) {
    boardElement.innerHTML = '';
    if (!boardData) return;
    // Geçici taşları harita olarak hazırla
    const tempTilesMap = new Map();
    if (temporaryTiles && temporaryTiles.length > 0) {
        temporaryTiles.forEach(t => {
            tempTilesMap.set(`${t.row}-${t.col}`, t);
        });
    }
    // Son onaylanan kelimenin hücrelerini işaretlemek için koordinat seti
    let highlightCoords = new Set();
    if (globalThis.lastApprovedWords) {
        globalThis.lastApprovedWords.forEach(wordData => {
            wordData.tiles.forEach(tile => {
                highlightCoords.add(`${tile.row}-${tile.col}`);
            });
        });
    }
    for (let row = 0; row < 15; row++) {
        for (let col = 0; col < 15; col++) {
            const cell = document.createElement('div');
            cell.classList.add('monitor-cell');
            // Bonus kare tipi
            const bonus = BOARD_LAYOUT[row][col];
            if (bonus) {
                if (bonus === '2L') { cell.classList.add('monitor-cell-double-letter'); cell.textContent = '2H'; }
                else if (bonus === '3L') { cell.classList.add('monitor-cell-triple-letter'); cell.textContent = '3H'; }
                else if (bonus === '2W') { cell.classList.add('monitor-cell-double-word'); cell.textContent = '2K'; }
                else if (bonus === '3W') { cell.classList.add('monitor-cell-triple-word'); cell.textContent = '3K'; }
                else if (bonus === 'STAR') { cell.classList.add('monitor-cell-center'); cell.textContent = '★'; }
            }
            // Önce geçici taş var mı bak
            const tempTile = tempTilesMap.get(`${row}-${col}`);
            if (tempTile) {
                cell.classList.add('monitor-cell-occupied', 'monitor-cell-temporary');
                let letter, value;
                if (tempTile.jokerChoice) {
                    letter = tempTile.jokerChoice.letter;
                    value = tempTile.jokerChoice.value;
                } else {
                    letter = tempTile.tileData.letter;
                    value = tempTile.tileData.value;
                }
                cell.innerHTML = `<span class="monitor-cell-letter">${letter}</span><span class="monitor-cell-value">${value}</span>`;
                if (tempTile.jokerChoice) cell.classList.add('monitor-cell-joker');
            } else {
                const tile = boardData[row][col];
                if (tile) {
                    cell.classList.add('monitor-cell-occupied');
                    cell.innerHTML = `<span class="monitor-cell-letter">${tile.isJoker ? (tile.chosenLetter || '★') : tile.letter}</span><span class="monitor-cell-value">${tile.isJoker ? (tile.chosenValue || 0) : tile.value}</span>`;
                    if (tile.isJoker) cell.classList.add('monitor-cell-joker');
                }
            }
            // Son onaylanan kelimenin harflerini vurgula
            if (highlightCoords.has(`${row}-${col}`)) {
                cell.classList.add('monitor-cell-highlight-success');
            }
            boardElement.appendChild(cell);
        }
    }
}

function renderPlayers(players, currentPlayerIndex) {
    playersElement.innerHTML = '';
    if (!players) return;

    // En yüksek puanı bul
    const maxScore = Math.max(...players.map(p => p.score));

    players.forEach((player, idx) => {
        const playerDiv = document.createElement('div');
        playerDiv.className = 'monitor-player' + (idx === currentPlayerIndex ? ' active' : '');

        // En yüksek puanlıya top-score class'ı ekle
        if (player.score === maxScore && maxScore > 0) {
            playerDiv.classList.add('top-score');
        }

        const rowDiv = document.createElement('div');
        rowDiv.className = 'monitor-player-row';
        const nameSpan = document.createElement('span');
        nameSpan.className = 'monitor-player-name';
        nameSpan.textContent = player.name;
        const scoreSpan = document.createElement('span');
        scoreSpan.className = 'monitor-player-score';
        scoreSpan.textContent = player.score;
        rowDiv.appendChild(nameSpan);
        rowDiv.appendChild(scoreSpan);
        playerDiv.appendChild(rowDiv);
        playersElement.appendChild(playerDiv);
    });
}

function renderStats(gameState) {
    if (!gameState) return;
    statsElement.innerHTML = '';
    const tileCount = gameState.tileBag.length;
    const turnCount = gameState.turnCount;
    statsElement.innerHTML = `
        <div class="monitor-stats-row"><span>Kalan Taş:</span><span>${tileCount}</span></div>
        <div class="monitor-stats-row"><span>Tur:</span><span>${turnCount}</span></div>
    `;
}

function renderTimer(remainingTime, isPaused) {
    if (remainingTime == null) return timerElement.textContent = '';
    const minutes = Math.floor(remainingTime / 60);
    const seconds = remainingTime % 60;
    timerElement.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}` + (isPaused ? ' (Duraklatıldı)' : '');
}

function renderMessages(message, type) {
    if (!message) return;
    messagesElement.innerHTML = `<div class="message${type ? ' ' + type : ''}">${message}</div>`;
}

function renderResults(data) {
    // Sadece oyun bitiminde çalışsın
    if (!data || !data.finalPlayers) return;

    isGameOver = true;
    const { finalPlayers, finisherName } = data;
    finalPlayers.sort((a, b) => b.score - a.score);
    const winner = finalPlayers[0];

    winnerNameSpan.textContent = winner.name;
    winnerScoreSpan.textContent = winner.score;

    playerResultsDetails.innerHTML = '';
    finalPlayers.forEach(player => {
        const column = document.createElement('div');
        column.classList.add('monitor-result-player-column');

        let wordsHTML = '';
        if (player.playedWords) {
            player.playedWords.forEach(wordData => {
                wordsHTML += `<li><span>${wordData.word.toUpperCase()}</span> <span>${wordData.score}</span></li>`;
            });
        }

        const subtotal = player.finalScoreDetails.subtotal;
        const adjustment = player.score - subtotal;
        let adjustmentText = `0`;

        if (player.name === finisherName) {
            adjustmentText = `Rakip Puanları: <span style="color: #2ecc71;">+${adjustment}</span>`;
        } else if (adjustment !== 0) {
            adjustmentText = `Kalan Harfler: <span style="color: #e74c3c;">${adjustment}</span>`;
        }

        column.innerHTML = `
            <h3>${player.name}</h3>
            <ul class="monitor-result-word-list">${wordsHTML}</ul>
            <div class="monitor-result-summary">
                <div><span>Ara Toplam:</span> <span>${subtotal}</span></div>
                <div><span>Düzeltme:</span> <span>${adjustmentText}</span></div>
                <hr>
                <div><span>FİNAL PUAN:</span> <span class="monitor-result-final-score">${player.score}</span></div>
            </div>
        `;

        playerResultsDetails.appendChild(column);
    });

    applauseSound.play();
    pyroEffect.classList.add('active');
    resultsModal.classList.remove('hidden');

    // NOT: Otomatik kapanma kaldırıldı - modal yeni oyun başlayana veya oyun kapanana kadar kalacak
    if (resultsModalTimeout) {
        clearTimeout(resultsModalTimeout);
        resultsModalTimeout = null;
    }
}

function closeResultsModal() {
    if (resultsModal && !resultsModal.classList.contains('hidden')) {
        resultsModal.classList.add('hidden');
        pyroEffect.classList.remove('active');
    }
    if (resultsModalTimeout) {
        clearTimeout(resultsModalTimeout);
        resultsModalTimeout = null;
    }
    isGameOver = false; // Oyun bitimi durumunu sıfırla
}

socket.on('updateGameState', (gameState) => {
    lastGameState = gameState;
    renderBoard(gameState.board, gameState.temporaryTiles);
    renderPlayers(gameState.players, gameState.currentPlayerIndex);
    renderStats(gameState);
    renderTimer(gameState.remainingTime, gameState.isPaused);

    // Sadece oyun bitimi durumunda değilse modalı kapat
    if (!isGameOver) {
        closeResultsModal();
    }
});

socket.on('timerTick', (data) => {
    renderTimer(data.remainingTime, data.isPaused);
});

socket.on('newGameMessage', (data) => {
    renderMessages(data.message, data.type);
});

socket.on('gameStarted', (gameState) => {
    lastGameState = gameState;
    renderBoard(gameState.board, gameState.temporaryTiles);
    renderPlayers(gameState.players, gameState.currentPlayerIndex);
    renderStats(gameState);
    renderTimer(gameState.remainingTime, gameState.isPaused);
    renderMessages('Oyun başladı!', 'info');

    // Yeni oyun başladığında modalı kesinlikle kapat
    closeResultsModal();
});

socket.on('disconnect', () => {
    closeResultsModal();
});

socket.on('gameOver', (data) => {
    renderResults(data);
});



// movePlayed eventinde son onaylanan kelimeyi güncelle ve sözlük bilgisini getir
socket.on('movePlayed', (data) => {
    globalThis.lastApprovedWords = data.moveDetails.words;
    // Board'u tekrar çizerek vurguyu güncelle
    if (lastGameState) {
        renderBoard(lastGameState.board, lastGameState.temporaryTiles);
    }

    // Oynanan kelimelerin anlamlarını getir
    if (data.moveDetails.words && data.moveDetails.words.length > 0) {
        const words = data.moveDetails.words.map(w => w.word);
        renderDictionary(words);
    }
});

// ========== YEREL SÖZLÜK FONKSİYONLARI ==========

/**
 * Yerel sözlükten (tdk_anlamlar.json) kelime tanımını getirir
 * @param {string} word - Anlamı aranacak kelime
 * @param {number} retries - Yeniden deneme sayısı
 * @returns {Promise<Array>} - Kelime tanımları dizisi
 */
async function fetchTDKDefinition(word, retries = 1) {
    const timeout = 5000; // 5 saniye timeout (yerel sözlük için yeterli)

    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            // Yerel sözlük endpoint'i (tdk_anlamlar.json'dan okur)
            const url = `/api/tdk/${encodeURIComponent(word.toLocaleLowerCase('tr-TR'))}`;

            // Timeout ile fetch
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);

            const response = await fetch(url, {
                signal: controller.signal,
                headers: {
                    'Accept': 'application/json'
                }
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                // 404 = kelime sözlükte yok (bu normal)
                if (response.status === 404) {
                    console.warn(`⚠️ Kelime yerel sözlükte bulunamadı: ${word}`);
                    return null;
                }
                // Diğer hatalar
                if (response.status === 503 || response.status === 504) {
                    throw new Error(`Sunucu hatası: ${response.status}`);
                }
                // Diğer hatalar için veri parse et
                const errorData = await response.json().catch(() => ({ error: 'Unknown error' }));
                throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
            }

            const data = await response.json();

            // Veri varsa direkt dön
            if (data && data.length > 0) {
                console.log(`✅ Yerel sözlükten bulundu (${word}):`, data);
                return data;
            } else {
                console.warn(`⚠️ Yerel sözlükte kelime bulunamadı (${word})`);
                return null;
            }

        } catch (error) {
            console.error(`❌ Sözlük hatası (${word}) - Deneme ${attempt + 1}/${retries + 1}:`, error.message);

            // Son deneme değilse bekle ve tekrar dene
            if (attempt < retries) {
                await new Promise(resolve => setTimeout(resolve, 1500)); // 1.5 saniye bekle
            } else {
                // Tüm denemeler başarısız
                return null;
            }
        }
    }

    return null;
}

/**
 * Birden fazla kelime için sözlük UI'ını günceller
 * @param {Array<string>} words - Anlamı aranacak kelimeler
 */
async function renderDictionary(words) {
    if (!words || words.length === 0) {
        dictionaryElement.innerHTML = '<div class="dictionary-empty">Henüz kelime oynanmadı</div>';
        return;
    }

    // Loading state göster
    showDictionaryLoading();

    try {
        // Her kelime için paralel olarak API çağrısı yap
        const promises = words.map(word => fetchTDKDefinition(word));
        const results = await Promise.all(promises);

        // Tüm sonuçlar null mu kontrol et
        const allFailed = results.every(r => r === null);
        if (allFailed) {
            showDictionaryError('Kelime(ler) yerel sözlükte bulunamadı.');
            return;
        }

        // Başlık artık HTML'de sabit olarak var, sadece kelime kartlarını oluştur
        let html = '';

        // Her kelime için kart oluştur
        // Seslendirme için kelime ve anlamları topla
        let wordsToSpeak = [];

        results.forEach((definitions, index) => {
            const word = words[index];
            html += createWordCard(word, definitions);

            // Seslendirme için ilk 2 anlamı al
            if (definitions && definitions.length > 0 && definitions[0].anlamlarListe) {
                const meanings = definitions[0].anlamlarListe.slice(0, 2).map(a => a.anlam).filter(Boolean);
                wordsToSpeak.push({
                    word: word.toLocaleUpperCase('tr-TR'),
                    meanings: meanings
                });
            } else {
                wordsToSpeak.push({ word: word.toLocaleUpperCase('tr-TR'), meanings: [] });
            }
        });

        dictionaryElement.innerHTML = html;

        // Tüm kelimeleri sırayla seslendir
        if (wordsToSpeak.length > 0) {
            speakAllWords(wordsToSpeak);
        }
    } catch (error) {
        console.error('Sözlük render hatası:', error);
        showDictionaryError('Kelime anlamları yüklenirken bir hata oluştu.');
    }
}

/**
 * Tek bir kelime için kart HTML'i oluşturur
 * @param {string} word - Kelime
 * @param {Array} definitions - TDK API'den gelen tanımlar
 * @returns {string} - HTML string
 */
function createWordCard(word, definitions) {
    if (!definitions || definitions.length === 0) {
        return `
            <div class="dictionary-word-card">
                <div class="dictionary-word-title">${word.toLocaleUpperCase('tr-TR')}</div>
                <div class="dictionary-error">
                    <div class="dictionary-error-icon">📚</div>
                    <div>Kelime yerel sözlükte bulunamadı</div>
                    <div style="font-size: 12px; margin-top: 8px; color: #95a5a6;">
                        Bu kelime tdk_anlamlar.json dosyasında mevcut değil.
                    </div>
                </div>
            </div>
        `;
    }

    // İlk sonucu al (genellikle en yaygın olan)
    const wordData = definitions[0];

    let definitionsHTML = '';

    // Anlamları listele (sadece ilk 2 anlam)
    if (wordData.anlamlarListe && wordData.anlamlarListe.length > 0) {
        wordData.anlamlarListe.slice(0, 2).forEach((anlam, index) => {
            let definitionText = anlam.anlam || '';
            let exampleText = '';

            // Örnek varsa ekle
            if (anlam.orneklerListe && anlam.orneklerListe.length > 0) {
                exampleText = `<div class="dictionary-example">Örnek: "${anlam.orneklerListe[0].ornek}"</div>`;
            }

            definitionsHTML += `
                <div class="dictionary-definition-item">
                    <span class="dictionary-definition-number">${index + 1}.</span>
                    ${definitionText}
                    ${exampleText}
                </div>
            `;
        });
    } else {
        // Eski API formatı için fallback
        definitionsHTML = `
            <div class="dictionary-definition-item">
                ${wordData.anlam || 'Anlam bilgisi mevcut değil'}
            </div>
        `;
    }

    return `
        <div class="dictionary-word-card">
            <div class="dictionary-word-title">${word.toLocaleUpperCase('tr-TR')}</div>
            <div class="dictionary-definitions">
                ${definitionsHTML}
            </div>
        </div>
    `;
}

/**
 * Loading state gösterir
 */
function showDictionaryLoading() {
    dictionaryElement.innerHTML = `
        <div class="dictionary-loading">
            <div class="dictionary-loading-spinner"></div>
            <div>Sözlükten kelime anlamları getiriliyor...</div>
        </div>
    `;
}

/**
 * Hata mesajı gösterir
 * @param {string} message - Hata mesajı
 */
function showDictionaryError(message) {
    dictionaryElement.innerHTML = `
        <div class="dictionary-error">
            <div class="dictionary-error-icon">⚠️</div>
            <div>${message}</div>
        </div>
    `;
}

// Sayfa yüklendiğinde boş state göster
document.addEventListener('DOMContentLoaded', () => {
    if (dictionaryElement) {
        dictionaryElement.innerHTML = '<div class="dictionary-empty">🎲 Oyun başladığında kelime anlamları burada görünecek</div>';
    }
});

// Board hücreleri için stil artık monitor.css'te tanımlı
// Inline style kaldırıldı - çözünürlükler arası tutarlılık için sabit px değerler kullanılıyor 