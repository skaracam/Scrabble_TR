// Socket.io bağlantısı - Mobil cihazlar için optimize edilmiş reconnection ayarları
const socket = io({
    reconnection: true,
    reconnectionAttempts: Infinity, // Sonsuz deneme
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
    timeout: 10000,
    pingTimeout: 30000,
    pingInterval: 5000,
    forceNew: false,
    transports: ['websocket', 'polling'] // WebSocket öncelikli, polling yedek
});

// Oyuncu adını sakla (rejoin için)
let myPlayerName = localStorage.getItem('scrabblePlayerName') || '';

// Wake Lock API - Ekranın kapanmasını önlemek için
let wakeLock = null;

async function requestWakeLock() {
    if ('wakeLock' in navigator) {
        try {
            wakeLock = await navigator.wakeLock.request('screen');
            console.log('Wake Lock aktif - ekran açık kalacak');
            wakeLock.addEventListener('release', () => {
                console.log('Wake Lock serbest bırakıldı');
            });
        } catch (err) {
            console.log('Wake Lock alınamadı:', err.message);
        }
    }
}

async function releaseWakeLock() {
    if (wakeLock !== null) {
        await wakeLock.release();
        wakeLock = null;
    }
}

// Sayfa görünürlük değiştiğinde bağlantıyı kontrol et
document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') {
        console.log('Sayfa görünür oldu - bağlantı kontrol ediliyor...');

        // Wake Lock'u yenile
        if (wakeLock !== null) {
            await requestWakeLock();
        }

        // Bağlantı kopmuşsa yeniden bağlan
        if (!socket.connected) {
            console.log('Bağlantı kopuk - yeniden bağlanılıyor...');
            socket.connect();
        } else if (myPlayerName && window.localGameState) {
            // Bağlıyız ama oyun durumunu güncelle
            socket.emit('requestGameState');
        }
    }
});

// Periyodik bağlantı kontrolü (30 saniyede bir)
setInterval(() => {
    if (document.visibilityState === 'visible' && !socket.connected) {
        console.log('Periyodik kontrol: Bağlantı kopuk - yeniden bağlanılıyor...');
        socket.connect();
    }
}, 30000);

// Socket.io bağlantı olayları
socket.on('connect', () => {
    console.log('Sunucuya bağlandı:', socket.id);
    // Bağlantı kopup yeniden kurulduysa ve oyuncu adı varsa rejoin dene
    if (myPlayerName && window.localGameState) {
        console.log('Yeniden bağlanma - rejoin deneniyor...');
        socket.emit('rejoinGame', { playerName: myPlayerName });
    }
    // Bağlantı koptu mesajını kaldır
    const disconnectOverlay = document.getElementById('disconnect-overlay');
    if (disconnectOverlay) {
        disconnectOverlay.remove();
    }
});

socket.on('disconnect', (reason) => {
    console.log('Bağlantı koptu:', reason);
    // Transport close veya ping timeout ise hemen yeniden bağlan
    if (reason === 'transport close' || reason === 'ping timeout') {
        setTimeout(() => socket.connect(), 500);
    }
    // Kullanıcıya bilgi ver
    showDisconnectOverlay('Bağlantı koptu! Yeniden bağlanılıyor...');
});

socket.on('reconnect_attempt', (attemptNumber) => {
    console.log('Yeniden bağlanma denemesi:', attemptNumber);
    showDisconnectOverlay(`Yeniden bağlanılıyor... (${attemptNumber})`);
});

socket.on('reconnect_failed', () => {
    console.log('Yeniden bağlantı başarısız');
    showDisconnectOverlay('Bağlantı kurulamadı. Sayfayı yenileyin.');
});

socket.on('rejoinSuccess', (data) => {
    console.log('Rejoin başarılı:', data);
    displayGameMessage('Oyuna geri döndünüz!', 'success');
});

socket.on('rejoinFailed', (data) => {
    console.log('Rejoin başarısız:', data.message);
    // Lobi ekranına dön
    loginScreen.classList.remove('hidden');
    gameScreen.classList.add('hidden');
    playerNameInput.disabled = false;
    joinButton.disabled = false;
    joinButton.textContent = 'Oyuna Katıl';
});

function showDisconnectOverlay(message) {
    let overlay = document.getElementById('disconnect-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'disconnect-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.8);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 10000;
            color: white;
            font-size: 1.5rem;
            text-align: center;
            flex-direction: column;
            gap: 20px;
        `;
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div style="animation: pulse 1.5s ease-in-out infinite;">
            <i class="fa-solid fa-wifi" style="font-size: 3rem; margin-bottom: 20px;"></i>
            <p>${message}</p>
        </div>
    `;
}

// Element Seçimleri
const loginScreen = document.getElementById('login-screen');
const gameScreen = document.getElementById('game-screen');
const boardElement = document.getElementById('scrabble-board');
const playersPanel = document.getElementById('players-panel');
const playerRackElement = document.getElementById('player-rack');
const tileCountElement = document.getElementById('tile-count');
const clearBoardButton = document.getElementById('clear-board-button');
const playWordButton = document.getElementById('play-word-button');
const gameMessageElement = document.getElementById('game-message');
const playerNameInput = document.getElementById('playerName');
const joinButton = document.getElementById('joinButton');
const playerList = document.getElementById('playerList');
const startButton = document.getElementById('startButton');
const passTurnButton = document.getElementById('pass-turn-button');
const shuffleRackButton = document.getElementById('shuffle-rack-button');
const exchangeTilesButton = document.getElementById('exchange-tiles-button');
const timerDisplay = document.getElementById('timer');
const pauseButton = document.getElementById('pause-button');
const jokerModal = document.getElementById('joker-modal');
const jokerLetterSelection = document.getElementById('joker-letter-selection');
const resultsModal = document.getElementById('results-modal');
const winnerNameSpan = document.getElementById('winner-name');
const winnerScoreSpan = document.getElementById('winner-score');
const playerResultsDetails = document.getElementById('player-results-details');
const playAgainButton = document.getElementById('play-again-button');
const applauseSound = document.getElementById('applause-sound');
const pyroEffect = document.querySelector('.pyro');
const moveTimeSelect = document.getElementById('moveTime');
const moveTimeHostContainer = document.getElementById('moveTimeHostContainer');
const moveTimeGuestContainer = document.getElementById('moveTimeGuestContainer');
const moveTimeGuestDisplay = document.getElementById('moveTimeGuestDisplay');
const previewBox = document.getElementById('preview-box');
const previewScoreValue = document.getElementById('preview-score-value');


// Değişkenler
let selectedTileInfo = null;
let isExchangeMode = false;
let jokerPlacementInfo = null;
const TILE_VALUES = { 'A': 1, 'B': 2, 'C': 3, 'Ç': 3, 'D': 3, 'E': 1, 'F': 8, 'G': 4, 'Ğ': 9, 'H': 6, 'I': 3, 'İ': 1, 'J': 9, 'K': 1, 'L': 1, 'M': 3, 'N': 2, 'O': 2, 'Ö': 6, 'P': 6, 'R': 1, 'S': 3, 'Ş': 5, 'T': 1, 'U': 3, 'Ü': 3, 'V': 8, 'Y': 3, 'Z': 4 };

// Son onaylanan kelimeyi tutacak değişken
globalThis.lastApprovedWords = null;

// Preview request ID - race condition'ı önlemek için
let previewRequestId = 0;

// Fonksiyonlar
function initializeJokerModal() { const alphabet = 'ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ'; jokerLetterSelection.innerHTML = ''; for (const letter of alphabet) { const button = document.createElement('button'); button.innerHTML = `<span class="tile-letter">${letter}</span><span class="tile-value">${TILE_VALUES[letter]}</span>`; button.addEventListener('click', () => handleJokerSelection(letter)); jokerLetterSelection.appendChild(button); } }

// Joker modal'ı kapatma - overlay tıklama
jokerModal.addEventListener('click', (e) => {
    if (e.target === jokerModal) {
        jokerModal.classList.add('hidden');
        jokerPlacementInfo = null;
        displayGameMessage('Joker yerleştirme iptal edildi.', 'info');
    }
});

// Joker modal'ı kapatma - ESC tuşu
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !jokerModal.classList.contains('hidden')) {
        jokerModal.classList.add('hidden');
        jokerPlacementInfo = null;
        displayGameMessage('Joker yerleştirme iptal edildi.', 'info');
    }
});

function handleJokerSelection(chosenLetter) {
    if (!jokerPlacementInfo) return;
    jokerModal.classList.add('hidden');

    const { row, col, rackIndex } = jokerPlacementInfo;
    const tileData = { letter: 'Joker', value: 0 };
    const jokerChoice = { letter: chosenLetter, value: TILE_VALUES[chosenLetter] || 0 };

    socket.emit('placeTileTemporary', { row, col, rackIndex, tileData, jokerChoice });
    socket.emit('requestPreviewUpdate', { action: 'add', tile: { row, col, rackIndex, tileData, jokerChoice } });

    jokerPlacementInfo = null;
}
function handleCellDoubleClick(cellElement) {
    cancelExchangeMode();
    const row = parseInt(cellElement.dataset.row);
    const col = parseInt(cellElement.dataset.col);
    previewRequestId++;
    const currentRequestId = previewRequestId;
    socket.emit('removeTileTemporary', { row, col });
    socket.emit('requestPreviewUpdate', { action: 'remove', row, col, requestId: currentRequestId });
}
function placeTileOnBoard(row, col, tileData, rackIndex) {
    if (tileData.letter === 'Joker') {
        jokerPlacementInfo = { row, col, rackIndex };
        jokerModal.classList.remove('hidden');
    } else {
        previewRequestId++;
        const currentRequestId = previewRequestId;
        socket.emit('placeTileTemporary', { row, col, tileData, rackIndex });
        socket.emit('requestPreviewUpdate', { action: 'add', tile: { row, col, rackIndex, tileData, jokerChoice: null }, requestId: currentRequestId });
    }
}
function displayGameMessage(message, type = 'info') { gameMessageElement.innerHTML = message; gameMessageElement.className = 'message'; gameMessageElement.classList.add(type); }
function cancelExchangeMode() { if (!isExchangeMode) return; isExchangeMode = false; exchangeTilesButton.classList.remove('active-exchange'); exchangeTilesButton.innerHTML = '<i class="fa-solid fa-retweet"></i> Değiştir'; document.querySelectorAll('.rack-tile.selected-for-exchange').forEach(el => el.classList.remove('selected-for-exchange')); displayGameMessage('Harf değiştirme iptal edildi.', 'info'); }

// Olay Dinleyicileri
playerNameInput.addEventListener('input', function () { this.value = this.value.toLocaleUpperCase('tr-TR'); });
joinButton.addEventListener('click', () => { const playerName = playerNameInput.value; if (playerName.trim() === '') { alert('Lütfen bir oyuncu adı girin.'); return; } myPlayerName = playerName; localStorage.setItem('scrabblePlayerName', playerName); joinButton.disabled = true; joinButton.textContent = 'Katılınıyor...'; socket.emit('joinGame', { playerName: playerName }); requestWakeLock(); });
moveTimeSelect.addEventListener('change', () => { const selectedTimeText = moveTimeSelect.options[moveTimeSelect.selectedIndex].text; socket.emit('hostSettingsChanged', { moveTime: selectedTimeText }); });
startButton.addEventListener('click', () => { const moveTime = document.getElementById('moveTime').value; socket.emit('startGame', { moveTime: moveTime }); });

// Kurallar butonu
const rulesBtn = document.getElementById('rules-info-btn');
const rulesModal = document.getElementById('rules-modal');
if (rulesBtn && rulesModal) {
    rulesBtn.addEventListener('click', () => rulesModal.classList.remove('hidden'));
    rulesModal.addEventListener('click', (e) => {
        if (e.target === rulesModal) rulesModal.classList.add('hidden');
    });
}
playAgainButton.addEventListener('click', () => {
    playAgainButton.disabled = true;
    socket.emit('requestPlayAgain');
});

socket.on('resetToLobby', () => {
    // Hide game/results screens, show lobby
    gameScreen.classList.add('hidden');
    resultsModal.classList.add('hidden');
    loginScreen.classList.remove('hidden');

    // Clean up UI elements from the game
    pyroEffect.classList.remove('active');
    applauseSound.pause();
    applauseSound.currentTime = 0;
    globalThis.lastApprovedWords = null;
    previewScoreValue.textContent = "0";

    // Re-enable the button for the host
    playAgainButton.disabled = false;
});


socket.on('updateLobby', (data) => {
    const { players, hostSettings } = data;
    let playerListHTML = '';
    let amIHost = false;
    let amIInGame = false;
    // Her zar yüzü için nokta HTML'leri
    const diceFaceHTML = {
        1: '<div class="dice-dot dot-c"></div>',
        2: '<div class="dice-dot dot-tl"></div><div class="dice-dot dot-br"></div>',
        3: '<div class="dice-dot dot-tl"></div><div class="dice-dot dot-c"></div><div class="dice-dot dot-br"></div>',
        4: '<div class="dice-dot dot-tl"></div><div class="dice-dot dot-tr"></div><div class="dice-dot dot-bl"></div><div class="dice-dot dot-br"></div>',
        5: '<div class="dice-dot dot-tl"></div><div class="dice-dot dot-tr"></div><div class="dice-dot dot-c"></div><div class="dice-dot dot-bl"></div><div class="dice-dot dot-br"></div>',
        6: '<div class="dice-dot dot-tl"></div><div class="dice-dot dot-ml"></div><div class="dice-dot dot-bl"></div><div class="dice-dot dot-tr"></div><div class="dice-dot dot-mr"></div><div class="dice-dot dot-br"></div>'
    };

    players.forEach(player => {
        const hostIcon = player.isHost ? '<span class="host-icon">👑</span>' : '';
        const faceHTML = diceFaceHTML[player.roll] || diceFaceHTML[1];

        playerListHTML += `
            <li>
                <div class="player-info">
                    <span class="player-name">${player.name}</span>
                    ${hostIcon}
                </div>
                <div class="dice-cube" title="Zar: ${player.roll}">
                    <div class="dice-face">${faceHTML}</div>
                </div>
            </li>
        `;
        if (player.id === socket.id) { amIHost = player.isHost; amIInGame = true; }
    });
    playerList.innerHTML = playerListHTML;
    if (amIInGame) { playerNameInput.disabled = true; joinButton.disabled = true; joinButton.textContent = 'Oyuna Katıldınız'; }
    else { playerNameInput.disabled = false; joinButton.disabled = false; joinButton.textContent = 'Oyuna Katıl'; }
    if (amIHost) {
        moveTimeHostContainer.classList.remove('hidden');
        moveTimeGuestContainer.classList.add('hidden');

        // Bot Ekle Butonu Kontrolü
        const botContainer = document.getElementById('bot-button-container');
        let addBotBtn = document.getElementById('add-bot-btn');
        if (!addBotBtn) {
            addBotBtn = document.createElement('button');
            addBotBtn.id = 'add-bot-btn';
            addBotBtn.className = 'action-button';
            addBotBtn.innerHTML = '<i class="fa-solid fa-robot"></i> Bot Oyuncu Ekle';
            addBotBtn.style.cssText = 'width: 100%; padding: 15px 20px; font-size: 1.1rem; margin: 10px 0; background: linear-gradient(145deg, #6c757d, #545b62); color: white; border: none; border-radius: 8px; cursor: pointer;';
            addBotBtn.onclick = () => socket.emit('addBot');
            botContainer.appendChild(addBotBtn);
        }

        // 4 oyuncu varsa bot ekleme butonunu gizle/pasif yap
        if (players.length >= 4) {
            botContainer.classList.add('hidden');
        } else {
            botContainer.classList.remove('hidden');
        }

        if (players.length >= 2) { startButton.classList.remove('hidden'); } else { startButton.classList.add('hidden'); }
    }
    else { moveTimeHostContainer.classList.add('hidden'); moveTimeGuestContainer.classList.remove('hidden'); startButton.classList.add('hidden'); if (hostSettings && hostSettings.moveTime) { moveTimeGuestDisplay.textContent = hostSettings.moveTime; } }
});
socket.on('joinFailed', (data) => { alert(data.message); playerNameInput.disabled = false; joinButton.disabled = false; joinButton.textContent = 'Oyuna Katıl'; });
socket.on('hostSettingsUpdated', (settings) => { if (settings.moveTime) { moveTimeGuestDisplay.textContent = settings.moveTime; } });
socket.on('gameStarted', (gameState) => { loginScreen.classList.add('hidden'); gameScreen.classList.remove('hidden'); updateUI(gameState); displayGameMessage('Oyun başladı! İlk oyuncu hamlesini yapıyor.', 'info'); });
socket.on('updateGameState', (gameState) => { updateUI(gameState); });
socket.on('newGameMessage', (data) => { displayGameMessage(data.message, data.type); });
socket.on('movePlayed', (data) => {
    document.querySelectorAll('.cell.highlight-success').forEach(cell => {
        cell.classList.remove('highlight-success');
    });
    globalThis.lastApprovedWords = data.moveDetails.words;
    highlightWords(data.moveDetails.words);
    previewScoreValue.textContent = "0";
    previewScoreValue.style.color = 'var(--success-green)';
});
socket.on('timerTick', (data) => { const minutes = Math.floor(data.remainingTime / 60); const seconds = data.remainingTime % 60; timerDisplay.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`; const icon = pauseButton.querySelector('i'); if (data.isPaused) { icon.classList.remove('fa-pause'); icon.classList.add('fa-play'); timerDisplay.style.color = 'lightgray'; } else { icon.classList.remove('fa-play'); icon.classList.add('fa-pause'); timerDisplay.style.color = 'white'; } });
pauseButton.addEventListener('click', () => { const icon = pauseButton.querySelector('i'); if (!window.localGameState) return; const me = window.localGameState.players.find(p => p.id === socket.id); if (!me || !me.isHost) { displayGameMessage('Sadece kurucu (Host) oyunu duraklatabilir.', 'warning'); return; } if (icon.classList.contains('fa-pause')) { socket.emit('pauseTimer'); } else { socket.emit('resumeTimer'); } });
socket.on('gameOver', (data) => {
    const { finalPlayers, finisherName } = data;
    finalPlayers.sort((a, b) => b.score - a.score);
    const winner = finalPlayers[0];
    winnerNameSpan.textContent = winner.name;
    winnerScoreSpan.textContent = winner.score;
    playerResultsDetails.innerHTML = '';
    finalPlayers.forEach(player => { const column = document.createElement('div'); column.classList.add('result-player-column'); let wordsHTML = ''; if (player.playedWords) { player.playedWords.forEach(wordData => { wordsHTML += `<li><span>${wordData.word.toLocaleUpperCase('tr-TR')}</span> <span>${wordData.score}</span></li>`; }); } const subtotal = player.finalScoreDetails.subtotal; const adjustment = player.score - subtotal; let adjustmentText = `0`; if (player.name === finisherName) { adjustmentText = `Rakip Puanları: <span style="color: var(--success-green);">+${adjustment}</span>`; } else if (adjustment !== 0) { adjustmentText = `Kalan Harfler: <span style="color: var(--error-red);">${adjustment}</span>`; } column.innerHTML = `<h3>${player.name}</h3><ul class="result-word-list">${wordsHTML}</ul><div class="result-summary"><div><span>Ara Toplam:</span> <span>${subtotal}</span></div><div><span>Düzeltme:</span> <span>${adjustmentText}</span></div><hr><div><span>FİNAL PUAN:</span> <span class="result-final-score">${player.score}</span></div></div>`; playerResultsDetails.appendChild(column); });

    const me = window.localGameState?.players.find(p => p.id === socket.id);
    if (me && me.isHost) {
        playAgainButton.classList.remove('hidden');
    } else {
        playAgainButton.classList.add('hidden');
    }

    applauseSound.play();
    pyroEffect.classList.add('active');
    resultsModal.classList.remove('hidden');
    gameScreen.classList.add('hidden');
});
socket.on('movePreviewed', (result) => {
    // Sadece en son request'in yanıtını işle
    if (result.requestId && result.requestId !== previewRequestId) {
        return; // Eski request, ignore et
    }
    if (result.error) {
        previewScoreValue.textContent = 'x';
        previewScoreValue.style.color = 'var(--error-red)';
    } else if (result.totalScore > 0) {
        previewScoreValue.textContent = `${result.totalScore}`;
        previewScoreValue.style.color = 'var(--success-green)';
    } else {
        previewScoreValue.textContent = '0';
        previewScoreValue.style.color = 'var(--success-green)';
    }
});

playWordButton.addEventListener('click', () => { cancelExchangeMode(); const temporaryTilesOnBoard = boardElement.querySelectorAll('.cell.temporary'); if (temporaryTilesOnBoard.length === 0) { displayGameMessage('Lütfen önce tahtaya harf yerleştirin.', 'warning'); return; } const moveData = { tiles: [] }; temporaryTilesOnBoard.forEach(cell => { moveData.tiles.push({ tileData: { letter: cell.dataset.originalLetter, value: parseInt(cell.dataset.originalValue) }, row: parseInt(cell.dataset.row), col: parseInt(cell.dataset.col), rackIndex: parseInt(cell.dataset.rackIndex), jokerChoice: cell.dataset.jokerChoice ? JSON.parse(cell.dataset.jokerChoice) : null }); }); socket.emit('playMove', moveData); });

// GÜNCELLENDİ: Pas geçme işlemi için onay mekanizması eklendi.
passTurnButton.addEventListener('click', () => {
    if (confirm("Sıranızı pas geçmek istediğinize emin misiniz? Bu işlem geri alınamaz.")) {
        cancelExchangeMode();
        socket.emit('passTurn');
        previewScoreValue.textContent = "0";
        previewScoreValue.style.color = 'var(--success-green)';
    }
});

shuffleRackButton.addEventListener('click', () => { if (!window.localGameState) return; const me = window.localGameState.players.find(p => p.id === socket.id); if (!me || !me.tiles || me.tiles.length === 0) return; for (let i = me.tiles.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[me.tiles[i], me.tiles[j]] = [me.tiles[j], me.tiles[i]]; } const tempTilesOwner = window.localGameState.temporaryTiles.length > 0 ? window.localGameState.temporaryTiles[0].playerId : null; renderRack(me.tiles, tempTilesOwner === socket.id ? window.localGameState.temporaryTiles : []); displayGameMessage('Harflerin karıştırıldı.', 'info'); });
exchangeTilesButton.addEventListener('click', () => { if (!window.localGameState || !window.localGameState.players.length || window.localGameState.players[window.localGameState.currentPlayerIndex].id !== socket.id) { displayGameMessage('Sıra sizde değil!', 'warning'); return; } if (!isExchangeMode) { if (window.localGameState.tileBag.length < 1) { displayGameMessage('Torbada harf yok, değiştirme yapılamaz.', 'error'); return; } isExchangeMode = true; exchangeTilesButton.classList.add('active-exchange'); exchangeTilesButton.innerHTML = '<i class="fa-solid fa-check"></i> Onayla'; displayGameMessage('Değiştirmek istediğin harfleri seç ve onayla.', 'info'); selectedTileInfo = null; document.querySelectorAll('.rack-tile.selected').forEach(el => el.classList.remove('selected')); } else { const tilesToExchange = document.querySelectorAll('.rack-tile.selected-for-exchange'); if (tilesToExchange.length === 0) { displayGameMessage('Değiştirmek için en az bir harf seçmelisiniz.', 'warning'); return; } const indices = Array.from(tilesToExchange).map(tile => parseInt(tile.dataset.rackIndex)); socket.emit('exchangeTiles', { indices: indices }); cancelExchangeMode(); } });
clearBoardButton.addEventListener('click', () => { cancelExchangeMode(); previewRequestId++; const currentRequestId = previewRequestId; socket.emit('clearAllTemporary'); socket.emit('requestPreviewUpdate', { action: 'clear', requestId: currentRequestId }); });
function updateUI(gameState) {
    const me = gameState.players.find(p => p.id === socket.id); if (!me) {
        // If the player is not in the game anymore (e.g., kicked or disconnected)
        // and the game hasn't ended, return them to the lobby.
        if (!resultsModal.classList.contains('hidden')) {
            // Game is over, do nothing
        } else {
            loginScreen.classList.remove('hidden');
            gameScreen.classList.add('hidden');
        }
        return;
    } window.localGameState = gameState; const tempTilesOwner = gameState.temporaryTiles.length > 0 ? gameState.temporaryTiles[0].playerId : null; setupPlayers(gameState.players, gameState.currentPlayerIndex); setupBoard(gameState.board, gameState.temporaryTiles); renderRack(me.tiles, tempTilesOwner === socket.id ? gameState.temporaryTiles : []); tileCountElement.textContent = gameState.tileBag.length; if (gameState.players.length > 0 && gameState.players[gameState.currentPlayerIndex]) { const currentPlayerNameEl = document.getElementById('current-player-name'); if (currentPlayerNameEl) { currentPlayerNameEl.textContent = gameState.players[gameState.currentPlayerIndex].name; } const turnCountEl = document.getElementById('turn-count'); if (turnCountEl) { turnCountEl.textContent = gameState.turnCount; } }
}
function createTileElement(tileData) {
    const tileElement = document.createElement('div');
    tileElement.classList.add('rack-tile');
    tileElement.draggable = true;
    const letterSpan = document.createElement('span');
    letterSpan.classList.add('tile-letter');
    letterSpan.textContent = tileData.letter === 'Joker' ? '★' : tileData.letter;
    const valueSpan = document.createElement('span');
    valueSpan.classList.add('tile-value');
    valueSpan.textContent = tileData.value;
    if (tileData.letter === 'Joker') tileElement.classList.add('joker');
    tileElement.appendChild(letterSpan);
    tileElement.appendChild(valueSpan);
    return tileElement;
}
function renderRack(tiles, myTemporaryTiles) { playerRackElement.innerHTML = ''; if (!tiles) return; const usedRackIndices = myTemporaryTiles.map(t => t.rackIndex); tiles.forEach((tile, index) => { const tileElement = createTileElement(tile); tileElement.dataset.rackIndex = index; if (usedRackIndices.includes(index)) { tileElement.classList.add('used'); tileElement.draggable = false; } tileElement.addEventListener('click', () => handleRackTileClick(tileElement, tile)); tileElement.addEventListener('dragstart', (e) => handleDragStart(e, tile, index, 'rack')); tileElement.addEventListener('dragover', handleDragOver); tileElement.addEventListener('drop', (e) => handleDropOnRack(e, index)); playerRackElement.appendChild(tileElement); }); }
function handleRackTileClick(tileElement, tileData) { if (!window.localGameState || !window.localGameState.players.length || window.localGameState.players[window.localGameState.currentPlayerIndex].id !== socket.id) { if (!isExchangeMode) displayGameMessage('Sıra sizde değil!', 'warning'); return; } if (tileElement.classList.contains('used')) return; if (isExchangeMode) { tileElement.classList.toggle('selected-for-exchange'); } else { if (tileElement.classList.contains('selected')) { tileElement.classList.remove('selected'); selectedTileInfo = null; } else { document.querySelectorAll('.rack-tile.selected').forEach(el => el.classList.remove('selected')); tileElement.classList.add('selected'); selectedTileInfo = { element: tileElement, tileData: tileData, rackIndex: parseInt(tileElement.dataset.rackIndex) }; } } }
function handleCellClick(cellElement) { if (isExchangeMode) { cancelExchangeMode(); return; } if (!selectedTileInfo) return; const { row, col } = cellElement.dataset; const { tileData, rackIndex } = selectedTileInfo; placeTileOnBoard(parseInt(row), parseInt(col), tileData, rackIndex); selectedTileInfo = null; document.querySelectorAll('.rack-tile.selected').forEach(el => el.classList.remove('selected')); }
function handleDropOnBoard(event, cellElement) { event.preventDefault(); const dataString = event.dataTransfer.getData('application/json'); if (!dataString) return; const { tileData, rackIndex, sourceType } = JSON.parse(dataString); if (sourceType !== 'rack') return; if (cellElement.classList.contains('occupied') || cellElement.classList.contains('temporary')) return; const { row, col } = cellElement.dataset; placeTileOnBoard(parseInt(row), parseInt(col), tileData, rackIndex); }
function handleDragStart(event, tileData, rackIndex, sourceType) { const data = { tileData, rackIndex, sourceType }; event.dataTransfer.setData('application/json', JSON.stringify(data)); event.dataTransfer.effectAllowed = 'move'; }
function handleDragOver(event) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }
function handleDropOnRack(event, targetIndex) { event.preventDefault(); const dataString = event.dataTransfer.getData('application/json'); if (!dataString) return; const { tileData, rackIndex: sourceIndex, sourceType } = JSON.parse(dataString); if (sourceType !== 'rack') return; const me = window.localGameState.players.find(p => p.id === socket.id); if (!me || sourceIndex === targetIndex) return; const [movedTile] = me.tiles.splice(sourceIndex, 1); me.tiles.splice(targetIndex, 0, movedTile); const tempTilesOwner = window.localGameState.temporaryTiles.length > 0 ? window.localGameState.temporaryTiles[0].playerId : null; renderRack(me.tiles, tempTilesOwner === socket.id ? window.localGameState.temporaryTiles : []); }
function highlightWords(words) {
    if (!words) return;
    let cellsToHighlight = [];
    words.forEach(wordData => {
        wordData.tiles.forEach(tile => {
            const cell = document.querySelector(`.cell[data-row='${tile.row}'][data-col='${tile.col}']`);
            if (cell && !cellsToHighlight.includes(cell)) {
                cellsToHighlight.push(cell);
            }
        });
    });
    cellsToHighlight.forEach(cell => {
        cell.classList.add('highlight-success');
    });
}
function setupBoard(boardData, temporaryTiles = []) {
    boardElement.innerHTML = '';
    const tempTilesMap = new Map();
    temporaryTiles.forEach(t => {
        tempTilesMap.set(`${t.row}-${t.col}`, t);
    });
    const boardLayout = [['3W', '', '', '2L', '', '', '', '3W', '', '', '', '2L', '', '', '3W'], ['', '2W', '', '', '', '3L', '', '', '', '3L', '', '', '', '2W', ''], ['', '', '2W', '', '', '', '2L', '', '2L', '', '', '', '2W', '', ''], ['2L', '', '', '2W', '', '', '', '2L', '', '', '', '2W', '', '', '2L'], ['', '', '', '', '2W', '', '', '', '', '', '2W', '', '', '', ''], ['', '3L', '', '', '', '3L', '', '', '', '3L', '', '', '', '3L', ''], ['', '', '2L', '', '', '', '2L', '', '2L', '', '', '', '2L', '', ''], ['3W', '', '', '2L', '', '', '', 'STAR', '', '', '', '2L', '', '', '3W'], ['', '', '2L', '', '', '', '2L', '', '2L', '', '', '', '2L', '', ''], ['', '3L', '', '', '', '3L', '', '', '', '3L', '', '', '', '3L', ''], ['', '', '', '', '2W', '', '', '', '', '', '2W', '', '', '', ''], ['2L', '', '', '2W', '', '', '', '2L', '', '', '', '2W', '', '', '2L'], ['', '', '2W', '', '', '', '2L', '', '2L', '', '', '', '2W', '', ''], ['', '2W', '', '', '', '3L', '', '', '', '3L', '', '', '', '2W', ''], ['3W', '', '', '2L', '', '', '', '3W', '', '', '', '2L', '', '', '3W']];
    for (let row = 0; row < 15; row++) {
        for (let col = 0; col < 15; col++) {
            const cell = document.createElement('div');
            cell.classList.add('cell');
            cell.dataset.row = row;
            cell.dataset.col = col;
            const permanentTile = boardData[row][col];
            const tempTile = tempTilesMap.get(`${row}-${col}`);
            if (permanentTile) {
                cell.classList.add('occupied');
                const bonus = boardLayout[row][col];
                if (bonus === '2L') cell.classList.add('double-letter');
                if (bonus === '3L') cell.classList.add('triple-letter');
                if (bonus === '2W' || bonus === 'STAR') cell.classList.add('double-word');
                if (bonus === '3W') cell.classList.add('triple-word');
                if (bonus === 'STAR') cell.classList.add('center');
                if (permanentTile.isJoker) {
                    cell.classList.add('played-joker');
                    cell.innerHTML = `<span class="cell-letter">${permanentTile.chosenLetter}</span><span class="cell-value">${permanentTile.chosenValue}</span>`;
                } else {
                    cell.innerHTML = `<span class="cell-letter">${permanentTile.letter}</span><span class="cell-value">${permanentTile.value}</span>`;
                }
            } else if (tempTile) {
                cell.classList.add('temporary');
                let letter, value, originalLetter, originalValue;
                if (tempTile.jokerChoice) {
                    letter = tempTile.jokerChoice.letter;
                    value = tempTile.jokerChoice.value;
                    originalLetter = 'Joker';
                    originalValue = 0;
                    cell.dataset.jokerChoice = JSON.stringify(tempTile.jokerChoice);
                } else {
                    letter = tempTile.tileData.letter;
                    value = tempTile.tileData.value;
                    originalLetter = letter;
                    originalValue = value;
                }
                cell.innerHTML = `<span class="cell-letter">${letter}</span><span class="cell-value">${value}</span>`;
                cell.dataset.originalLetter = originalLetter;
                cell.dataset.originalValue = originalValue;
                cell.dataset.rackIndex = tempTile.rackIndex;
                if (tempTile.playerId === socket.id) {
                    cell.addEventListener('dblclick', () => handleCellDoubleClick(cell));
                }
            } else {
                cell.addEventListener('click', () => handleCellClick(cell));
                cell.addEventListener('dragover', handleDragOver);
                cell.addEventListener('drop', (e) => handleDropOnBoard(e, cell));
                const bonus = boardLayout[row][col];
                let bonusText = '';
                switch (bonus) {
                    case '2L': cell.classList.add('double-letter'); bonusText = '2H'; break;
                    case '3L': cell.classList.add('triple-letter'); bonusText = '3H'; break;
                    case '2W': cell.classList.add('double-word'); bonusText = '2K'; break;
                    case '3W': cell.classList.add('triple-word'); bonusText = '3K'; break;
                    case 'STAR': cell.classList.add('center'); break;
                }
                if (bonusText) { cell.textContent = bonusText; }
            }
            boardElement.appendChild(cell);
        }
    }
    // Tahta her çizildiğinde, son onaylanan kelimeyi tekrar vurgula
    if (globalThis.lastApprovedWords) {
        highlightWords(globalThis.lastApprovedWords);
    }
}
function setupPlayers(players, currentPlayerIndex) {
    if (!playersPanel) return;
    playersPanel.innerHTML = '';
    if (!players) return;
    // En yüksek puanı bul
    const maxScore = Math.max(...players.map(p => p.score));
    players.forEach((player, index) => {
        const card = document.createElement('div');
        card.classList.add('player-card');
        card.id = `player-${player.id}`;
        if (index === currentPlayerIndex) {
            card.classList.add('active');
        }
        // En yüksek puanlıya top-score class'ı ekle
        if (player.score === maxScore && maxScore > 0) {
            card.classList.add('top-score');
        }
        const oldCard = document.getElementById(card.id);
        const oldScore = oldCard ? parseInt(oldCard.querySelector('.player-score')?.textContent || '0') : player.score;
        const nameDiv = `<div class="player-name">${player.name}</div>`;
        const scoreDiv = `<div class="player-score">${player.score}</div>`;
        card.innerHTML = nameDiv + scoreDiv;
        if (player.score > oldScore) {
            const scoreElement = card.querySelector('.player-score');
            scoreElement.classList.add('score-pop');
            setTimeout(() => scoreElement.classList.remove('score-pop'), 500);
        }
        playersPanel.appendChild(card);
    });
}
document.addEventListener('DOMContentLoaded', initializeJokerModal);
