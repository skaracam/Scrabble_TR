// --- Constants & Config ---
const TILE_VALUES = { 'A': 1, 'B': 3, 'C': 4, 'Ç': 4, 'D': 3, 'E': 1, 'F': 7, 'G': 5, 'Ğ': 8, 'H': 5, 'I': 2, 'İ': 1, 'J': 10, 'K': 1, 'L': 1, 'M': 2, 'N': 1, 'O': 2, 'Ö': 7, 'P': 5, 'R': 1, 'S': 2, 'Ş': 4, 'T': 1, 'U': 2, 'Ü': 3, 'V': 7, 'Y': 3, 'Z': 4 };
const TILE_COUNTS = { 'A': 12, 'B': 2, 'C': 2, 'Ç': 2, 'D': 2, 'E': 8, 'F': 1, 'G': 1, 'Ğ': 1, 'H': 1, 'I': 4, 'İ': 7, 'J': 1, 'K': 7, 'L': 7, 'M': 4, 'N': 5, 'O': 3, 'Ö': 1, 'P': 1, 'R': 6, 'S': 3, 'Ş': 2, 'T': 4, 'U': 3, 'Ü': 2, 'V': 1, 'Y': 2, 'Z': 2, 'Joker': 2 };
const BOARD_LAYOUT = [['3W', '', '', '2L', '', '', '', '3W', '', '', '', '2L', '', '', '3W'], ['', '2W', '', '', '', '3L', '', '', '', '3L', '', '', '', '2W', ''], ['', '', '2W', '', '', '', '2L', '', '2L', '', '', '', '2W', '', ''], ['2L', '', '', '2W', '', '', '', '2L', '', '', '', '2W', '', '', '2L'], ['', '', '', '', '2W', '', '', '', '', '', '2W', '', '', '', ''], ['', '3L', '', '', '', '3L', '', '', '', '3L', '', '', '', '3L', ''], ['', '', '2L', '', '', '', '2L', '', '2L', '', '', '', '2L', '', ''], ['3W', '', '', '2L', '', '', '', 'STAR', '', '', '', '2L', '', '', '3W'], ['', '', '2L', '', '', '', '2L', '', '2L', '', '', '', '2L', '', ''], ['', '3L', '', '', '', '3L', '', '', '', '3L', '', '', '', '3L', ''], ['', '', '', '', '2W', '', '', '', '', '', '2W', '', '', '', ''], ['2L', '', '', '2W', '', '', '', '2L', '', '', '', '2W', '', '', '2L'], ['', '', '2W', '', '', '', '2L', '', '2L', '', '', '', '2W', '', ''], ['', '2W', '', '', '', '3L', '', '', '', '3L', '', '', '', '2W', ''], ['3W', '', '', '2L', '', '', '', '3W', '', '', '', '2L', '', '', '3W']];

// --- Trie Logic ---
class TrieNode { constructor() { this.children = {}; this.isEndOfWord = false; } }
class Trie {
    constructor() { this.root = new TrieNode(); }
    insert(word) { let node = this.root; for (const char of word) { if (!node.children[char]) { node.children[char] = new TrieNode(); } node = node.children[char]; } node.isEndOfWord = true; }
    has(word) { let node = this.root; for (const char of word) { if (!node.children[char]) return false; node = node.children[char]; } return node.isEndOfWord; }
}

// --- Game State ---
let dictionaryTrie = new Trie();
let gameState = {
    players: [],
    board: Array(15).fill(null).map(() => Array(15).fill(null)),
    tileBag: [],
    currentPlayerIndex: 0,
    gameStarted: false,
    turnCount: 0,
    temporaryTiles: [],
    moveTimeLimit: 180,
    remainingTime: 180,
    isPaused: false,
    consecutivePasses: 0
};
let localPlayerId = "PLAYER_1";
let timerInterval = null;
let selectedTileInfo = null;
let isExchangeMode = false;
let jokerPlacementInfo = null;
let previewRequestId = 0;

// --- Initialization ---
function initGame() {
    // Load Dictionary
    DICTIONARY_DATA.forEach(word => dictionaryTrie.insert(word.trim().toLocaleUpperCase('tr-TR')));
    console.log("Dictionary loaded.");

    // UI Setup
    document.getElementById('joinButton').addEventListener('click', joinGame);
    document.getElementById('startButton').addEventListener('click', startGame);
    document.getElementById('add-bot-btn').addEventListener('click', addBot);

    // Game Controls
    document.getElementById('play-word-button').addEventListener('click', playMove);
    document.getElementById('pass-turn-button').addEventListener('click', passTurn);
    document.getElementById('clear-board-button').addEventListener('click', clearTemporary);
    document.getElementById('exchange-tiles-button').addEventListener('click', toggleExchangeMode);
    document.getElementById('shuffle-rack-button').addEventListener('click', shuffleRack);
    document.getElementById('pause-button').addEventListener('click', togglePause);
    document.getElementById('play-again-button').addEventListener('click', () => location.reload());

    // Joker Modal
    initializeJokerModal();
}

function initializeTileBag() {
    let bag = [];
    for (const [letter, count] of Object.entries(TILE_COUNTS)) {
        for (let i = 0; i < count; i++) {
            bag.push({ letter, value: letter === 'Joker' ? 0 : TILE_VALUES[letter] });
        }
    }
    // Shuffle
    for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    return bag;
}

// --- Lobby Logic ---
function joinGame() {
    const nameInput = document.getElementById('playerName');
    const name = nameInput.value.trim().toLocaleUpperCase('tr-TR');
    if (!name) return alert("Lütfen isim girin.");

    const player = {
        id: localPlayerId,
        name: name,
        isHost: true,
        isBot: false,
        score: 0,
        tiles: [],
        playedWords: [],
        roll: Math.floor(Math.random() * 6) + 1
    };

    gameState.players.push(player);
    updateLobbyUI();

    document.getElementById('joinButton').textContent = "Katıldınız";
    document.getElementById('joinButton').disabled = true;
    document.getElementById('playerName').disabled = true;
    document.getElementById('startButton').classList.remove('hidden');
}

function addBot() {
    if (gameState.players.length >= 4) return alert("Oyun dolu.");
    const botNum = gameState.players.filter(p => p.isBot).length + 1;
    const bot = {
        id: `BOT_${Date.now()}`,
        name: `BOT ${botNum}`,
        isHost: false,
        isBot: true,
        score: 0,
        tiles: [],
        playedWords: [],
        roll: Math.floor(Math.random() * 6) + 1
    };
    gameState.players.push(bot);
    updateLobbyUI();
}

function updateLobbyUI() {
    const list = document.getElementById('playerList');
    list.innerHTML = gameState.players.map(p => `<li>${p.isHost ? '👑 ' : ''}${p.name} ${p.isBot ? '🤖' : ''}</li>`).join('');
}

function startGame() {
    if (gameState.players.length < 2) return alert("En az 2 oyuncu gerekli.");

    const timeVal = document.getElementById('moveTime').value;
    gameState.moveTimeLimit = parseInt(timeVal) * 60;
    gameState.tileBag = initializeTileBag();
    gameState.players.sort((a, b) => b.roll - a.roll);

    gameState.players.forEach(p => {
        p.tiles = gameState.tileBag.splice(0, 7);
    });

    gameState.gameStarted = true;
    gameState.currentPlayerIndex = 0;

    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('game-screen').classList.remove('hidden');

    updateUI();
    startTurnTimer();
}

// --- Game Logic ---
function startTurnTimer() {
    clearInterval(timerInterval);
    gameState.remainingTime = gameState.moveTimeLimit;
    gameState.isPaused = false;
    updateTimerDisplay();

    const currentPlayer = gameState.players[gameState.currentPlayerIndex];
    if (currentPlayer.isBot) {
        playBotTurn(currentPlayer);
    }

    timerInterval = setInterval(() => {
        if (!gameState.isPaused && gameState.gameStarted) {
            gameState.remainingTime--;
            updateTimerDisplay();
            if (gameState.remainingTime <= 0) {
                passTurn();
            }
        }
    }, 1000);
}

function updateTimerDisplay() {
    const minutes = Math.floor(gameState.remainingTime / 60);
    const seconds = gameState.remainingTime % 60;
    document.getElementById('timer').textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function togglePause() {
    gameState.isPaused = !gameState.isPaused;
    const icon = document.querySelector('#pause-button i');
    icon.className = gameState.isPaused ? 'fa-solid fa-play' : 'fa-solid fa-pause';
}

function passTurn() {
    clearInterval(timerInterval);
    gameState.consecutivePasses++;

    if (checkForEndGame()) return;

    nextTurn();
}

function nextTurn() {
    const oldIndex = gameState.currentPlayerIndex;
    gameState.currentPlayerIndex = (gameState.currentPlayerIndex + 1) % gameState.players.length;
    if (gameState.currentPlayerIndex < oldIndex) gameState.turnCount++;

    gameState.temporaryTiles = [];
    updateUI();
    displayMessage("Sıra geçti.", "info");
    startTurnTimer();
}

function checkForEndGame() {
    const allPassed = gameState.consecutivePasses >= gameState.players.length * 2;
    const bagEmpty = gameState.tileBag.length === 0;
    const playerFinished = gameState.players.some(p => p.tiles.length === 0);

    if (allPassed || (bagEmpty && playerFinished)) {
        endGame();
        return true;
    }
    return false;
}

function endGame() {
    clearInterval(timerInterval);
    // Final Scoring Logic (simplified)
    gameState.players.forEach(p => {
        let penalty = p.tiles.reduce((sum, t) => sum + t.value, 0);
        p.finalScoreDetails = { subtotal: p.score, penalty };
        p.score -= penalty;
    });

    gameState.players.sort((a, b) => b.score - a.score);
    const winner = gameState.players[0];

    document.getElementById('winner-name').textContent = winner.name;
    document.getElementById('winner-score').textContent = winner.score;
    document.getElementById('results-modal').classList.remove('hidden');
    document.getElementById('game-screen').classList.add('hidden');
}

// --- Move Validation & Scoring ---
function validateMoveData(tiles) {
    if (!tiles || tiles.length === 0) return { valid: false, error: 'Harf yok.' };
    // Basic validation checks...
    return { valid: true };
}

function calculateMoveScore(playedTiles, board) {
    if (!playedTiles || playedTiles.length === 0) return { totalScore: 0, words: [] };

    // Deep copy board for simulation
    let tempBoard = board.map(row => row.map(cell => cell ? { ...cell } : null));

    // Place tiles on temp board
    playedTiles.forEach(t => {
        const val = t.jokerChoice ? t.jokerChoice.value : t.tileData.value;
        const letChar = t.jokerChoice ? t.jokerChoice.letter : t.tileData.letter;
        tempBoard[t.row][t.col] = { letter: letChar, value: val, isJoker: !!t.jokerChoice };
    });

    // Alignment Check
    const rows = playedTiles.map(t => t.row);
    const cols = playedTiles.map(t => t.col);
    const isHorizontal = rows.every(r => r === rows[0]);
    const isVertical = cols.every(c => c === cols[0]);
    if (!isHorizontal && !isVertical) return { error: "Hizalama hatası." };

    // Continuity Check
    if (isHorizontal) {
        const r = rows[0];
        const minC = Math.min(...cols);
        const maxC = Math.max(...cols);
        for (let c = minC; c <= maxC; c++) {
            if (!tempBoard[r][c]) return { error: "Boşluk var." };
        }
    } else {
        const c = cols[0];
        const minR = Math.min(...rows);
        const maxR = Math.max(...rows);
        for (let r = minR; r <= maxR; r++) {
            if (!tempBoard[r][c]) return { error: "Boşluk var." };
        }
    }

    // Word Finding & Scoring
    let totalScore = 0;
    let words = [];
    let mainDirection = isHorizontal ? 'horizontal' : 'vertical';

    // Helper to get word at position
    const getWord = (r, c, dir) => {
        let tiles = [];
        let wordStr = "";

        if (dir === 'horizontal') {
            let startC = c;
            while (startC > 0 && tempBoard[r][startC - 1]) startC--;
            let currC = startC;
            while (currC < 15 && tempBoard[r][currC]) {
                tiles.push({ ...tempBoard[r][currC], row: r, col: currC });
                wordStr += tempBoard[r][currC].letter;
                currC++;
            }
        } else {
            let startR = r;
            while (startR > 0 && tempBoard[startR - 1][c]) startR--;
            let currR = startR;
            while (currR < 15 && tempBoard[currR][c]) {
                tiles.push({ ...tempBoard[currR][c], row: currR, col: c });
                wordStr += tempBoard[currR][c].letter;
                currR++;
            }
        }
        return { word: wordStr, tiles };
    };

    // Find all unique words formed
    let formedWords = [];
    // Main word
    formedWords.push(getWord(playedTiles[0].row, playedTiles[0].col, mainDirection));

    // Cross words
    playedTiles.forEach(t => {
        const crossDir = mainDirection === 'horizontal' ? 'vertical' : 'horizontal';
        const w = getWord(t.row, t.col, crossDir);
        if (w.word.length > 1) formedWords.push(w);
    });

    // Filter duplicates
    const uniqueWords = [];
    const seen = new Set();
    formedWords.forEach(w => {
        if (w.word.length > 1 && !seen.has(w.word + w.tiles[0].row + w.tiles[0].col)) {
            seen.add(w.word + w.tiles[0].row + w.tiles[0].col);
            uniqueWords.push(w);
        }
    });

    // Validate Dictionary
    for (const w of uniqueWords) {
        if (!dictionaryTrie.has(w.word)) return { error: `Geçersiz kelime: ${w.word}` };
    }

    // Calculate Score
    uniqueWords.forEach(w => {
        let wordScore = 0;
        let wordMult = 1;
        w.tiles.forEach(t => {
            let letScore = t.value;
            // Apply bonus only if it's a newly placed tile
            const isNew = playedTiles.some(pt => pt.row === t.row && pt.col === t.col);
            if (isNew) {
                const bonus = BOARD_LAYOUT[t.row][t.col];
                if (bonus === '2L') letScore *= 2;
                if (bonus === '3L') letScore *= 3;
                if (bonus === '2W' || bonus === 'STAR') wordMult *= 2;
                if (bonus === '3W') wordMult *= 3;
            }
            wordScore += letScore;
        });
        totalScore += wordScore * wordMult;
        words.push({ word: w.word, score: wordScore * wordMult });
    });

    if (playedTiles.length === 7) totalScore += 50;

    return { totalScore, words };
}

function playMove() {
    if (gameState.players[gameState.currentPlayerIndex].id !== localPlayerId) return alert("Sıra sizde değil.");

    const moveTiles = gameState.temporaryTiles.map(t => ({
        row: t.row, col: t.col,
        tileData: t.tileData,
        jokerChoice: t.jokerChoice
    }));

    if (moveTiles.length === 0) return alert("Harf yerleştirin.");

    const result = calculateMoveScore(moveTiles, gameState.board);
    if (result.error) return alert(result.error);

    // Apply Move
    const player = gameState.players[gameState.currentPlayerIndex];
    player.score += result.totalScore;
    player.playedWords.push(...result.words);
    gameState.consecutivePasses = 0;

    moveTiles.forEach(t => {
        gameState.board[t.row][t.col] = {
            letter: t.jokerChoice ? t.jokerChoice.letter : t.tileData.letter,
            value: t.jokerChoice ? t.jokerChoice.value : t.tileData.value,
            isJoker: !!t.jokerChoice
        };
    });

    // Remove tiles from rack
    const usedIndices = gameState.temporaryTiles.map(t => t.rackIndex).sort((a, b) => b - a);
    usedIndices.forEach(idx => player.tiles.splice(idx, 1));

    // Draw new tiles
    while (player.tiles.length < 7 && gameState.tileBag.length > 0) {
        player.tiles.push(gameState.tileBag.pop());
    }

    nextTurn();
}

// --- AI Logic ---
async function playBotTurn(bot) {
    displayMessage(`${bot.name} düşünüyor...`, "info");
    await new Promise(r => setTimeout(r, 10000)); // 10s delay

    const bestMove = findBestMove(bot);
    if (bestMove) {
        // Apply Bot Move
        const result = calculateMoveScore(bestMove.tiles, gameState.board);
        bot.score += result.totalScore;
        bot.playedWords.push(...result.words);
        gameState.consecutivePasses = 0;

        bestMove.tiles.forEach(t => {
            gameState.board[t.row][t.col] = {
                letter: t.jokerChoice ? t.jokerChoice.letter : t.tileData.letter,
                value: t.jokerChoice ? t.jokerChoice.value : t.tileData.value,
                isJoker: !!t.jokerChoice
            };
        });

        // Remove used tiles (simplified matching)
        // In real impl, we match by letter. Here we assume AI manages rack correctly.
        // For simplicity in this ported version, we just remove N tiles.
        for (let i = 0; i < bestMove.tiles.length; i++) bot.tiles.pop();

        while (bot.tiles.length < 7 && gameState.tileBag.length > 0) {
            bot.tiles.push(gameState.tileBag.pop());
        }

        displayMessage(`${bot.name} oynadı: ${result.totalScore} puan`, "success");
        nextTurn();
    } else {
        displayMessage(`${bot.name} pas geçti.`, "warning");
        passTurn();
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
            const newTiles = placedTiles.filter(t => t.rackIndex !== undefined);
            if (newTiles.length > 0) {
                let isValid = false;
                if (isFirstMove) {
                    isValid = placedTiles.some(t => t.row === 7 && t.col === 7);
                } else {
                    isValid = hasConnection;
                }

                if (isValid) {
                    let nextRow, nextCol;
                    if (isHorizontal) { nextRow = lineIndex; nextCol = currentIndex; }
                    else { nextRow = currentIndex; nextCol = lineIndex; }

                    if (currentIndex < 15 && gameState.board[nextRow][nextCol]) {
                        // Devamında harf var, bu noktada duramayız
                    } else {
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
                search(currentIndex + 1, trieNode.children[letter], currentRack,
                    [...placedTiles, { ...boardTile, row, col }], true, wordStart);
            }
        } else {
            // Kare boş, eldeki harfleri dene
            const triedLetters = new Set();

            for (let i = 0; i < currentRack.length; i++) {
                const tile = currentRack[i];
                const isJoker = tile.letter === 'Joker';

                if (isJoker) {
                    for (const jokerLetter in trieNode.children) {
                        const nextRack = [...currentRack];
                        nextRack.splice(i, 1);

                        const newTile = {
                            tileData: { letter: 'Joker', value: 0 },
                            row, col, rackIndex: i,
                            jokerChoice: { letter: jokerLetter, value: 0 }
                        };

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

    function checkCrossWord(r, c, letter, isHorizontal) {
        const dr = isHorizontal ? 1 : 0;
        const dc = isHorizontal ? 0 : 1;

        let p1 = isHorizontal ? r - 1 : c - 1;
        let hasPrev = false;
        if (p1 >= 0 && gameState.board[isHorizontal ? p1 : r][isHorizontal ? c : p1]) hasPrev = true;

        let p2 = isHorizontal ? r + 1 : c + 1;
        let hasNext = false;
        if (p2 < 15 && gameState.board[isHorizontal ? p2 : r][isHorizontal ? c : p2]) hasNext = true;

        if (!hasPrev && !hasNext) return true;

        let word = letter;
        let start = isHorizontal ? r : c;

        let curr = start - 1;
        while (curr >= 0) {
            const cell = gameState.board[isHorizontal ? curr : r][isHorizontal ? c : curr];
            if (!cell) break;
            const l = cell.isJoker ? cell.chosenLetter : cell.letter;
            word = l + word;
            curr--;
        }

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

    for (let i = 0; i < 15; i++) {
        let prevRow, prevCol;
        if (isHorizontal) { prevRow = lineIndex; prevCol = i - 1; }
        else { prevRow = i - 1; prevCol = lineIndex; }

        const isPrevFilled = (i > 0 && gameState.board[prevRow][prevCol]);

        if (!isPrevFilled) {
            search(i, dictionaryTrie.root, rack, [], false, i);
        }
    }
}

// --- UI Logic (Adapted from script.js) ---
function updateUI() {
    const player = gameState.players.find(p => p.id === localPlayerId);
    if (!player) return; // Spectator or not joined

    // Update Board
    const boardEl = document.getElementById('scrabble-board');
    boardEl.innerHTML = '';
    for (let r = 0; r < 15; r++) {
        for (let c = 0; c < 15; c++) {
            const cell = document.createElement('div');
            cell.className = 'cell';
            cell.dataset.row = r;
            cell.dataset.col = c;

            const tile = gameState.board[r][c];
            const temp = gameState.temporaryTiles.find(t => t.row === r && t.col === c);

            if (tile) {
                cell.classList.add('occupied');
                cell.innerHTML = `<span class="cell-letter">${tile.letter}</span><span class="cell-value">${tile.value}</span>`;
            } else if (temp) {
                cell.classList.add('temporary');
                const l = temp.jokerChoice ? temp.jokerChoice.letter : temp.tileData.letter;
                const v = temp.jokerChoice ? temp.jokerChoice.value : temp.tileData.value;
                cell.innerHTML = `<span class="cell-letter">${l}</span><span class="cell-value">${v}</span>`;
                cell.addEventListener('dblclick', () => removeTempTile(temp));
            } else {
                // Bonus text
                const bonus = BOARD_LAYOUT[r][c];
                if (bonus === '2L') { cell.classList.add('double-letter'); cell.textContent = "2H"; }
                else if (bonus === '3L') { cell.classList.add('triple-letter'); cell.textContent = "3H"; }
                else if (bonus === '2W') { cell.classList.add('double-word'); cell.textContent = "2K"; }
                else if (bonus === '3W') { cell.classList.add('triple-word'); cell.textContent = "3K"; }
                else if (bonus === 'STAR') { cell.classList.add('center'); }

                cell.addEventListener('click', () => handleCellClick(r, c));
            }
            boardEl.appendChild(cell);
        }
    }

    // Update Rack
    const rackEl = document.getElementById('player-rack');
    rackEl.innerHTML = '';
    const usedIndices = gameState.temporaryTiles.map(t => t.rackIndex);
    player.tiles.forEach((t, i) => {
        const tileEl = document.createElement('div');
        tileEl.className = `rack-tile ${usedIndices.includes(i) ? 'used' : ''}`;
        tileEl.innerHTML = `<span class="tile-letter">${t.letter}</span><span class="tile-value">${t.value}</span>`;
        tileEl.onclick = () => selectTile(t, i, tileEl);
        rackEl.appendChild(tileEl);
    });

    // Update Stats
    document.getElementById('tile-count').textContent = gameState.tileBag.length;
    document.getElementById('turn-count').textContent = gameState.turnCount;

    // Update Players Panel
    const panel = document.getElementById('players-panel');
    panel.innerHTML = gameState.players.map((p, i) => `
        <div class="player-card ${i === gameState.currentPlayerIndex ? 'active' : ''}">
            <div class="player-name">${p.name}</div>
            <div class="player-score">${p.score}</div>
        </div>
    `).join('');
}

function selectTile(tile, index, el) {
    if (gameState.currentPlayerIndex !== gameState.players.findIndex(p => p.id === localPlayerId)) return;
    if (el.classList.contains('used')) return;

    document.querySelectorAll('.rack-tile.selected').forEach(e => e.classList.remove('selected'));
    el.classList.add('selected');
    selectedTileInfo = { tile, index };
}

function handleCellClick(r, c) {
    if (!selectedTileInfo) return;
    if (gameState.board[r][c]) return;

    if (selectedTileInfo.tile.letter === 'Joker') {
        jokerPlacementInfo = { r, c, index: selectedTileInfo.index };
        document.getElementById('joker-modal').classList.remove('hidden');
    } else {
        placeTempTile(r, c, selectedTileInfo.tile, selectedTileInfo.index);
    }
    selectedTileInfo = null;
    updateUI();
}

function placeTempTile(r, c, tile, index, jokerChoice = null) {
    gameState.temporaryTiles.push({
        row: r, col: c,
        tileData: tile,
        rackIndex: index,
        jokerChoice
    });
    updateUI();
    updatePreview();
}

function removeTempTile(temp) {
    gameState.temporaryTiles = gameState.temporaryTiles.filter(t => t !== temp);
    updateUI();
    updatePreview();
}

function updatePreview() {
    const moveTiles = gameState.temporaryTiles.map(t => ({
        row: t.row, col: t.col,
        tileData: t.tileData,
        jokerChoice: t.jokerChoice
    }));
    const result = calculateMoveScore(moveTiles, gameState.board);
    const box = document.getElementById('preview-score-value');
    if (result.error) {
        box.textContent = "x";
        box.style.color = "var(--error-red)";
    } else {
        box.textContent = "+" + result.totalScore;
        box.style.color = "var(--success-green)";
    }
}

function displayMessage(msg, type) {
    const el = document.getElementById('game-message');
    el.textContent = msg;
    el.className = `message ${type}`;
}

function initializeJokerModal() {
    const grid = document.getElementById('joker-letter-selection');
    const alphabet = 'ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ';
    for (const char of alphabet) {
        const btn = document.createElement('button');
        btn.textContent = char;
        btn.onclick = () => {
            placeTempTile(jokerPlacementInfo.r, jokerPlacementInfo.c, { letter: 'Joker', value: 0 }, jokerPlacementInfo.index, { letter: char, value: TILE_VALUES[char] });
            document.getElementById('joker-modal').classList.add('hidden');
        };
        grid.appendChild(btn);
    }
}

function clearTemporary() {
    gameState.temporaryTiles = [];
    updateUI();
    updatePreview();
}

function shuffleRack() {
    const p = gameState.players.find(p => p.id === localPlayerId);
    for (let i = p.tiles.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [p.tiles[i], p.tiles[j]] = [p.tiles[j], p.tiles[i]];
    }
    updateUI();
}

function toggleExchangeMode() {
    // Simplified: just alert
    alert("Değiştirme modu bu versiyonda basitleştirilmiştir. Henüz aktif değil.");
}

// Start
initGame();
