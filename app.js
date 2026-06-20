/* ==========================================================================
   Seat Picker - app.js
   Core SPA Logic: Student management, Interactive Grid, Constraint Solver,
   Audio Synth, Canvas Image Generator, Drag & Drop Swapping
   ========================================================================== */

// 1. SOUND SYNTHESIZER (Web Audio API)
class SoundSynth {
  constructor() {
    this.ctx = null;
  }

  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  // Play a short click/tick sound for roulette or slot scrolling
  playTick() {
    this.init();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(800, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(150, this.ctx.currentTime + 0.08);
    
    gain.gain.setValueAtTime(0.15, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.08);
    
    osc.start();
    osc.stop(this.ctx.currentTime + 0.09);
  }

  // Play a drumroll build-up sound
  playDrumroll(durationSec = 2) {
    this.init();
    const bufferSize = this.ctx.sampleRate * durationSec;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    
    // Fill buffer with white noise
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    
    const noiseNode = this.ctx.createBufferSource();
    noiseNode.buffer = buffer;
    
    // Create a lowpass filter that sweeps up/down
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(200, this.ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(1200, this.ctx.currentTime + durationSec);
    
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.12, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + durationSec);
    
    noiseNode.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    
    noiseNode.start();
  }

  // Play a beautiful success fanfare
  playSuccess() {
    this.init();
    const now = this.ctx.currentTime;
    const notes = [261.63, 329.63, 392.00, 523.25]; // C4, E4, G4, C5
    
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.1);
      
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.15, now + idx * 0.1 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.1 + 0.4);
      
      osc.start(now + idx * 0.1);
      osc.stop(now + idx * 0.1 + 0.45);
    });
  }

  // Play a quick buzzer/error sound
  playBuzzer() {
    this.init();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(130, this.ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(100, this.ctx.currentTime + 0.2);
    
    gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.2);
    
    osc.start();
    osc.stop(this.ctx.currentTime + 0.22);
  }
}

const synth = new SoundSynth();

// 2. STATE MANAGEMENT
const STATE = {
  profileKey: 'class-1',
  students: [], // Array of { id, name, number, gender, pinSeat, avoidPartners }
  rows: 5,
  cols: 6,
  disabledSeats: new Set(), // Set of seat numbers (1-indexed) representing empty spaces
  drawResults: {}, // seatNumber (1-indexed string) -> student object
  history: [], // Previous draw results for comparison
  activeStep: 1,
  
  // Drawing configurations
  drawMode: 'instant',
  isDrawing: false,
  drawSequence: [], // Array of { student, seatNum } for step-by-step reveals
  drawIndex: 0,
  drawTimer: null,
  drawPaused: false,
  
  // Dialog state
  activeConstraintStudentId: null
};

// 3. SEAT RESOLVER & CONSTRAINT SOLVER (Backtracking CSP)
class SeatResolver {
  constructor(students, rows, cols, disabledSeats) {
    this.students = [...students];
    this.rows = rows;
    this.cols = cols;
    this.disabledSeats = disabledSeats; // Set
    
    // Prepare seats list (excluding disabled ones)
    this.allSeats = [];
    const totalSeatsCount = rows * cols;
    for (let i = 1; i <= totalSeatsCount; i++) {
      if (!disabledSeats.has(i)) {
        this.allSeats.push(i);
      }
    }
  }

  // Get index coord
  getCoords(seatNum) {
    const r = Math.ceil(seatNum / this.cols);
    const c = seatNum % this.cols === 0 ? this.cols : seatNum % this.cols;
    return { r, c };
  }

  // Check if two seats are neighbors (sharing edge: left, right, top, bottom)
  areNeighbors(s1, s2) {
    const c1 = this.getCoords(s1);
    const c2 = this.getCoords(s2);
    return Math.abs(c1.r - c2.r) + Math.abs(c1.c - c2.c) === 1;
  }

  // Shuffle array utility
  shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }

  // Primary Solver Method
  solve() {
    // 1. Validate if active seats count is enough
    if (this.allSeats.length < this.students.length) {
      throw new Error(`배치할 학생 수(${this.students.length}명)가 교실 실제 좌석 수(${this.allSeats.length}개)보다 많습니다! 좌석 구조를 넓혀주세요.`);
    }

    // 2. Pre-assign pinned seats
    const assigned = {}; // seatNum -> student
    const assignedStudentIds = new Set();
    const assignedSeats = new Set();

    // Check if pinned seat conflicts exist
    for (const student of this.students) {
      if (student.pinSeat) {
        const pin = parseInt(student.pinSeat);
        if (this.disabledSeats.has(pin) || pin > (this.rows * this.cols) || pin < 1) {
          throw new Error(`[오류] ${student.name} 학생의 고정석(좌석번호 ${pin})이 현재 활성화된 좌석 범위 밖이거나 통로입니다.`);
        }
        if (assigned[pin]) {
          throw new Error(`[오류] 좌석번호 ${pin}에 여러 학생(${assigned[pin].name}, ${student.name})이 동시에 고정석으로 지정되었습니다.`);
        }
        assigned[pin] = student;
        assignedStudentIds.add(student.id);
        assignedSeats.add(pin);
      }
    }

    // Filter out students and seats that have been pre-assigned
    const remainingStudents = this.students.filter(s => !assignedStudentIds.has(s.id));
    const remainingSeats = this.allSeats.filter(s => !assignedSeats.has(s));

    // Try a randomized backtracking solver
    // Since classroom size is small (<= 144 cells), a simple backtracking search with shuffle works quickly.
    // We add a retry cap. If we fail, we relax constraints (ignore avoidPartners) to guarantee completion.
    let solution = null;
    const maxSolverAttempts = 150;
    
    for (let attempt = 0; attempt < maxSolverAttempts; attempt++) {
      this.shuffle(remainingStudents);
      this.shuffle(remainingSeats);
      
      const currentAssigned = { ...assigned };
      if (this.backtrack(remainingStudents, 0, remainingSeats, currentAssigned)) {
        solution = currentAssigned;
        break;
      }
    }

    // If solver fails due to tight constraints, fall back to soft-ignoring the dislikes
    if (!solution) {
      console.warn("제약조건이 너무 엄격하여 일부 짝 방지(dislike) 수칙을 무시하고 배치를 완성합니다.");
      const currentAssigned = { ...assigned };
      this.shuffle(remainingStudents);
      this.shuffle(remainingSeats);
      for (let i = 0; i < remainingStudents.length; i++) {
        currentAssigned[remainingSeats[i]] = remainingStudents[i];
      }
      solution = currentAssigned;
      solution._relaxed = true; // flag to warn user
    }

    return solution;
  }

  // Recursive CSP backtrack search
  backtrack(students, studentIdx, seats, assigned) {
    if (studentIdx >= students.length) {
      return true; // All assigned
    }

    const student = students[studentIdx];

    // Try assigning to each remaining available seat
    for (let i = 0; i < seats.length; i++) {
      const seat = seats[i];
      
      // Check if seat is free in this search branch
      if (assigned[seat]) continue;

      // Verify the avoidPartners constraint
      if (this.isValidSeat(student, seat, assigned)) {
        assigned[seat] = student;
        
        // Remove seat temporarily from pool
        const nextSeats = seats.filter(s => s !== seat);
        
        if (this.backtrack(students, studentIdx + 1, nextSeats, assigned)) {
          return true;
        }
        
        // Backtrack
        delete assigned[seat];
      }
    }

    return false;
  }

  // Verify constraints for a student at a seat
  isValidSeat(student, seatNum, assigned) {
    // Check neighbors
    for (const neighborSeatStr in assigned) {
      const neighborSeat = parseInt(neighborSeatStr);
      const neighborStudent = assigned[neighborSeat];
      
      if (this.areNeighbors(seatNum, neighborSeat)) {
        // Check s1 dislikes s2 OR s2 dislikes s1
        if (student.avoidPartners && student.avoidPartners.includes(neighborStudent.id)) {
          return false;
        }
        if (neighborStudent.avoidPartners && neighborStudent.avoidPartners.includes(student.id)) {
          return false;
        }
      }
    }
    return true;
  }
}

// 4. UI INTERFACE & EVENT BINDINGS
document.addEventListener('DOMContentLoaded', () => {
  initApp();
});

function initApp() {
  lucide.createIcons();
  
  // Load saved profiles lists from localStorage
  loadProfilesList();
  loadProfileData();

  // Navigation Click Handlers
  document.querySelectorAll('.step-item').forEach(item => {
    item.addEventListener('click', () => {
      const targetStep = parseInt(item.getAttribute('data-step'));
      if (canNavigateTo(targetStep)) {
        navigateToStep(targetStep);
      }
    });
  });

  // Step 1: Excel Import Upload
  const dropzone = document.getElementById('excel-dropzone');
  const fileInput = document.getElementById('excel-file');
  
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) {
      handleFileImport(e.dataTransfer.files[0]);
    }
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
      handleFileImport(fileInput.files[0]);
    }
  });

  // Parse Text Input Names
  document.getElementById('btn-parse-names').addEventListener('click', () => {
    parseTextNames();
  });

  // Clear Students
  document.getElementById('btn-clear-students').addEventListener('click', () => {
    if (confirm('모든 학생 목록과 설정이 삭제됩니다. 계속하시겠습니까?')) {
      STATE.students = [];
      saveProfileData();
      renderStudentTable();
      updateStudentStats();
    }
  });

  // Navigation buttons
  document.getElementById('btn-go-to-step2').addEventListener('click', () => {
    if (STATE.students.length === 0) {
      alert('최소 한 명 이상의 학생을 등록해 주세요.');
      return;
    }
    navigateToStep(2);
  });
  document.getElementById('btn-back-to-step1').addEventListener('click', () => navigateToStep(1));
  document.getElementById('btn-go-to-step3').addEventListener('click', () => {
    const activeSeats = (STATE.rows * STATE.cols) - STATE.disabledSeats.size;
    if (activeSeats < STATE.students.length) {
      alert(`배치할 학생 수(${STATE.students.length}명)가 실제 좌석 수(${activeSeats}개)보다 많습니다. 행/열을 더 늘리거나 빈 자리를 줄여주세요.`);
      return;
    }
    navigateToStep(3);
  });
  document.getElementById('btn-back-to-step2').addEventListener('click', () => {
    stopDrawing();
    navigateToStep(2);
  });

  // Step 2: Counters for Rows/Cols
  document.querySelectorAll('.counter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      const action = btn.getAttribute('data-action');
      const input = document.getElementById(targetId);
      let val = parseInt(input.value);
      
      if (action === 'inc') val = Math.min(12, val + 1);
      if (action === 'dec') val = Math.max(1, val - 1);
      
      input.value = val;
      if (targetId === 'seat-rows') STATE.rows = val;
      if (targetId === 'seat-cols') STATE.cols = val;
      
      saveProfileData();
      renderConfigGrid();
      updateLayoutStats();
    });
  });

  // Direct Row/Col Input change handlers
  document.getElementById('seat-rows').addEventListener('change', (e) => {
    STATE.rows = Math.max(1, Math.min(12, parseInt(e.target.value) || 5));
    e.target.value = STATE.rows;
    saveProfileData();
    renderConfigGrid();
    updateLayoutStats();
  });
  document.getElementById('seat-cols').addEventListener('change', (e) => {
    STATE.cols = Math.max(1, Math.min(12, parseInt(e.target.value) || 6));
    e.target.value = STATE.cols;
    saveProfileData();
    renderConfigGrid();
    updateLayoutStats();
  });

  // Layout Presets Click Handlers
  document.querySelectorAll('.preset-buttons button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-buttons button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      applyPreset(btn.getAttribute('data-preset'));
    });
  });

  // Step 3: Draw Mode Selection Card Clicks
  document.querySelectorAll('.mode-card').forEach(card => {
    card.addEventListener('click', () => {
      const mode = card.getAttribute('data-mode');
      STATE.drawMode = mode;
      setupDrawScreen();
    });
  });

  // Play/Pause / Skip during drawing
  document.getElementById('btn-draw-play-pause').addEventListener('click', () => {
    toggleDrawPause();
  });
  document.getElementById('btn-draw-skip').addEventListener('click', () => {
    skipDrawing();
  });

  // Step 4: Final results actions
  document.getElementById('btn-export-image').addEventListener('click', () => {
    exportLayoutAsImage();
  });
  document.getElementById('btn-print-layout').addEventListener('click', () => {
    window.print();
  });
  document.getElementById('btn-redraw').addEventListener('click', () => {
    if (confirm('현재 배치 결과를 초기화하고 다시 추첨하시겠습니까?')) {
      stopDrawing();
      navigateToStep(3);
    }
  });
  document.getElementById('btn-save-as-history').addEventListener('click', () => {
    saveToHistory();
  });

  // Dialog box constraint inputs
  document.getElementById('btn-close-dialog').addEventListener('click', closeConstraintDialog);
  document.getElementById('btn-cancel-constraint').addEventListener('click', closeConstraintDialog);
  document.getElementById('btn-save-constraint').addEventListener('click', saveConstraintForm);
  
  document.getElementById('chk-pin-seat').addEventListener('change', (e) => {
    document.getElementById('pin-seat-selector-wrapper').style.display = e.target.checked ? 'block' : 'none';
  });
  document.getElementById('chk-avoid-partner').addEventListener('change', (e) => {
    document.getElementById('avoid-partner-selector-wrapper').style.display = e.target.checked ? 'block' : 'none';
  });

  // Profile Selector
  document.getElementById('profile-select').addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'new-profile') {
      const name = prompt('새 학급 프로필의 이름을 입력해 주세요 (예: 3학년 2반):');
      if (name) {
        const key = 'profile_' + Date.now();
        // Register new key in index lists
        const profiles = JSON.parse(localStorage.getItem('seatpicker_profiles') || '[]');
        profiles.push({ key, name });
        localStorage.setItem('seatpicker_profiles', JSON.stringify(profiles));
        loadProfilesList();
        document.getElementById('profile-select').value = key;
        STATE.profileKey = key;
        // Default clean state
        STATE.students = [];
        STATE.rows = 5;
        STATE.cols = 6;
        STATE.disabledSeats.clear();
        STATE.drawResults = {};
        saveProfileData();
        renderStudentTable();
        navigateToStep(1);
      } else {
        document.getElementById('profile-select').value = STATE.profileKey;
      }
    } else {
      STATE.profileKey = val;
      loadProfileData();
      navigateToStep(1);
    }
  });

  document.getElementById('btn-save-profile').addEventListener('click', () => {
    saveProfileData();
    alert('학급 정보가 기기에 안전하게 저장되었습니다.');
  });

  navigateToStep(1);
}

// 5. HELPER LOGICS & WORKFLOWS
function canNavigateTo(step) {
  if (step === 1) return true;
  if (step === 2 && STATE.students.length > 0) return true;
  if (step === 3 && STATE.students.length > 0) {
    const activeSeats = (STATE.rows * STATE.cols) - STATE.disabledSeats.size;
    return activeSeats >= STATE.students.length;
  }
  if (step === 4 && Object.keys(STATE.drawResults).length > 0) return true;
  return false;
}

function navigateToStep(step) {
  STATE.activeStep = step;
  
  // Update step indicators styling
  document.querySelectorAll('.step-item').forEach(item => {
    const s = parseInt(item.getAttribute('data-step'));
    item.classList.remove('active', 'completed');
    if (s === step) item.classList.add('active');
    else if (s < step) item.classList.add('completed');
  });

  // Switch sections
  document.querySelectorAll('.step-section').forEach(sec => sec.classList.remove('active'));
  document.getElementById(`step-section-${step}`).classList.add('active');

  // Trigger step-specific renders
  if (step === 1) {
    renderStudentTable();
    updateStudentStats();
  } else if (step === 2) {
    renderConfigGrid();
    updateLayoutStats();
  } else if (step === 3) {
    // Return to draw selection screen
    document.getElementById('draw-mode-selection').classList.add('active');
    document.getElementById('draw-animation-screen').classList.remove('active');
    stopDrawing();
  } else if (step === 4) {
    renderFinalResultsGrid();
    updateResultsSidebar();
  }
}

// 6. PROFILES SYSTEM
function loadProfilesList() {
  const select = document.getElementById('profile-select');
  select.innerHTML = '';
  
  let profiles = JSON.parse(localStorage.getItem('seatpicker_profiles') || '[]');
  if (profiles.length === 0) {
    profiles = [
      { key: 'class-1', name: '1분반 (기본)' },
      { key: 'class-2', name: '2분반' },
      { key: 'class-3', name: '3분반' }
    ];
    localStorage.setItem('seatpicker_profiles', JSON.stringify(profiles));
  }

  profiles.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.key;
    opt.innerText = p.name;
    select.appendChild(opt);
  });

  const separator = document.createElement('option');
  separator.disabled = true;
  separator.innerText = '────────────────';
  select.appendChild(separator);

  const addNew = document.createElement('option');
  addNew.value = 'new-profile';
  addNew.innerText = '+ 새 학급 등록...';
  select.appendChild(addNew);
}

function loadProfileData() {
  const data = JSON.parse(localStorage.getItem(`seatpicker_data_${STATE.profileKey}`) || '{}');
  
  STATE.students = data.students || [];
  STATE.rows = data.rows || 5;
  STATE.cols = data.cols || 6;
  STATE.disabledSeats = new Set(data.disabledSeats || []);
  STATE.drawResults = data.drawResults || {};
  STATE.history = data.history || [];

  // Update inputs
  document.getElementById('seat-rows').value = STATE.rows;
  document.getElementById('seat-cols').value = STATE.cols;
  document.getElementById('profile-select').value = STATE.profileKey;
}

function saveProfileData() {
  const data = {
    students: STATE.students,
    rows: STATE.rows,
    cols: STATE.cols,
    disabledSeats: Array.from(STATE.disabledSeats),
    drawResults: STATE.drawResults,
    history: STATE.history
  };
  localStorage.setItem(`seatpicker_data_${STATE.profileKey}`, JSON.stringify(data));
}

// 7. STEP 1: PARSING NAMES & EXCEL IMPORT
function handleFileImport(file) {
  const reader = new FileReader();
  
  if (file.name.endsWith('.csv')) {
    reader.onload = function(e) {
      parseCSVText(e.target.result);
    };
    reader.readAsText(file, 'utf-8');
  } else {
    // Try SheetJS Excel parsing
    reader.onload = function(e) {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        
        // Convert to array of arrays
        const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
        processExcelRows(rows);
      } catch (err) {
        console.error(err);
        alert('엑셀 파일을 읽는 중에 오류가 발생했습니다. 오프라인인 경우 CSV 파일이나 직접 입력을 추천합니다.');
      }
    };
    reader.readAsArrayBuffer(file);
  }
}

// Process row arrays from Excel/CSV
function processExcelRows(rows) {
  // Try to find name column
  // Filter out empty rows
  const parsed = [];
  let currentNum = STATE.students.length + 1;

  for (let r = 0; r < rows.length; r++) {
    if (!rows[r]) continue;
    const row = rows[r].map(c => String(c || '').trim());
    if (row.length === 0 || row.join('') === '') continue;

    // Check if it's header row
    if (r === 0 && (row.includes('이름') || row.includes('Name') || row.includes('번호'))) {
      continue;
    }

    let name = '';
    let number = currentNum;
    let gender = null;

    if (row.length === 1) {
      name = row[0];
    } else if (row.length >= 2) {
      // First is number, second is name
      const numVal = parseInt(row[0]);
      if (!isNaN(numVal)) {
        number = numVal;
        name = row[1];
      } else {
        name = row[0];
        // check gender in col 2
        const sex = row[1].toLowerCase();
        if (sex.includes('남') || sex.includes('m') || sex.includes('남성')) gender = 'm';
        if (sex.includes('여') || sex.includes('f') || sex.includes('여성')) gender = 'f';
      }
    }
    
    if (row.length >= 3) {
      const sex = row[2].toLowerCase();
      if (sex.includes('남') || sex.includes('m') || sex.includes('남성')) gender = 'm';
      if (sex.includes('여') || sex.includes('f') || sex.includes('여성')) gender = 'f';
    }

    if (name) {
      parsed.push({
        id: 'std_' + Math.random().toString(36).substr(2, 9),
        name: name,
        number: number,
        gender: gender,
        pinSeat: null,
        avoidPartners: []
      });
      currentNum++;
    }
  }

  if (parsed.length > 0) {
    STATE.students = [...STATE.students, ...parsed];
    // Sort students by number
    STATE.students.sort((a,b) => a.number - b.number);
    saveProfileData();
    renderStudentTable();
    updateStudentStats();
    alert(`${parsed.length}명의 학생을 성공적으로 등록했습니다.`);
  } else {
    alert('파일에서 학생 명단을 찾지 못했습니다.');
  }
}

function parseCSVText(text) {
  const lines = text.split(/\r?\n/);
  const rows = lines.map(line => line.split(','));
  processExcelRows(rows);
}

// Parse text area input
function parseTextNames() {
  const text = document.getElementById('student-names-textarea').value.trim();
  if (!text) {
    alert('이름을 입력해 주세요.');
    return;
  }

  const lines = text.split(/[\n,;]+/);
  const parsed = [];
  let currentNum = STATE.students.length + 1;

  lines.forEach(line => {
    const chunk = line.trim();
    if (!chunk) return;

    // Check if line starts with a number e.g. "1 홍길동" or "홍길동"
    const match = chunk.match(/^(\d+)[\s,]+(.+)$/);
    let number = currentNum;
    let name = chunk;

    if (match) {
      number = parseInt(match[1]);
      name = match[2].trim();
    }

    // Check duplicates
    if (name) {
      parsed.push({
        id: 'std_' + Math.random().toString(36).substr(2, 9),
        name: name,
        number: number,
        gender: null,
        pinSeat: null,
        avoidPartners: []
      });
      currentNum++;
    }
  });

  if (parsed.length > 0) {
    STATE.students = [...STATE.students, ...parsed];
    STATE.students.sort((a,b) => a.number - b.number);
    saveProfileData();
    renderStudentTable();
    updateStudentStats();
    document.getElementById('student-names-textarea').value = '';
    alert(`${parsed.length}명의 학생이 등록되었습니다.`);
  }
}

function updateStudentStats() {
  document.getElementById('student-count').innerText = STATE.students.length;
}

// Render student list table
function renderStudentTable() {
  const tbody = document.getElementById('student-table-body');
  tbody.innerHTML = '';

  if (STATE.students.length === 0) {
    tbody.innerHTML = `
      <tr class="empty-row">
        <td colspan="4" class="text-center text-muted">등록된 학생이 없습니다. 왼쪽에서 입력해 주세요.</td>
      </tr>
    `;
    return;
  }

  STATE.students.forEach((student, index) => {
    const tr = document.createElement('tr');
    
    // Number Cell
    const tdNum = document.createElement('td');
    tdNum.innerText = student.number;
    tr.appendChild(tdNum);

    // Name Cell
    const tdName = document.createElement('td');
    tdName.innerHTML = `<strong>${student.name}</strong>`;
    tr.appendChild(tdName);

    // Gender Cell with toggle button
    const tdGender = document.createElement('td');
    let genderClass = 'unspecified';
    let genderText = '미지정';
    if (student.gender === 'm') { genderClass = 'm'; genderText = '남'; }
    if (student.gender === 'f') { genderClass = 'f'; genderText = '여'; }
    
    const badge = document.createElement('span');
    badge.className = `badge-gender ${genderClass}`;
    badge.innerText = genderText;
    badge.style.cursor = 'pointer';
    badge.addEventListener('click', () => {
      // Rotate genders: null -> m -> f -> null
      if (student.gender === null) student.gender = 'm';
      else if (student.gender === 'm') student.gender = 'f';
      else student.gender = null;
      saveProfileData();
      renderStudentTable();
    });
    tdGender.appendChild(badge);
    tr.appendChild(tdGender);

    // Constraints Settings Cell
    const tdConstraints = document.createElement('td');
    const container = document.createElement('div');
    container.className = 'constraint-tag-container';

    // Show tags if exists
    if (student.pinSeat) {
      const tag = document.createElement('span');
      tag.className = 'constraint-tag pinned';
      tag.innerHTML = `<i data-lucide="pin" class="icon-inline"></i> ${student.pinSeat}번 자리 <button class="btn-remove-tag">&times;</button>`;
      tag.querySelector('.btn-remove-tag').addEventListener('click', (e) => {
        e.stopPropagation();
        student.pinSeat = null;
        saveProfileData();
        renderStudentTable();
      });
      container.appendChild(tag);
    }

    if (student.avoidPartners && student.avoidPartners.length > 0) {
      const tag = document.createElement('span');
      tag.className = 'constraint-tag avoid';
      tag.innerHTML = `<i data-lucide="user-x" class="icon-inline"></i> 짝금지 ${student.avoidPartners.length}명 <button class="btn-remove-tag">&times;</button>`;
      tag.querySelector('.btn-remove-tag').addEventListener('click', (e) => {
        e.stopPropagation();
        student.avoidPartners = [];
        saveProfileData();
        renderStudentTable();
      });
      container.appendChild(tag);
    }

    // Set Constraint Button
    const btnSet = document.createElement('button');
    btnSet.className = 'btn-set-constraint';
    btnSet.innerText = '+ 조건 설정';
    btnSet.addEventListener('click', () => {
      openConstraintDialog(student);
    });
    container.appendChild(btnSet);

    tdConstraints.appendChild(container);
    tr.appendChild(tdConstraints);
    tbody.appendChild(tr);
  });

  lucide.createIcons();
}

// 8. STEP 2: CLASSROOM SEAT LAYOUT SETUP
function applyPreset(presetType) {
  STATE.disabledSeats.clear();
  
  if (presetType === 'grid') {
    // Full Grid
  } else if (presetType === 'rows-2') {
    // 2-desks split by a center vertical aisle
    // e.g. column index 2 and 4 are empty pathways (if 6 columns total)
    const mid = Math.ceil(STATE.cols / 2);
    for (let r = 1; r <= STATE.rows; r++) {
      const seatNum = (r - 1) * STATE.cols + mid;
      STATE.disabledSeats.add(seatNum);
    }
  } else if (presetType === 'groups-4') {
    // 4-desks clusters
    // Turn alternate columns or spacing cells into path
    for (let r = 1; r <= STATE.rows; r++) {
      for (let c = 1; c <= STATE.cols; c++) {
        if (r % 3 === 0 || c % 3 === 0) {
          const seatNum = (r - 1) * STATE.cols + c;
          STATE.disabledSeats.add(seatNum);
        }
      }
    }
  } else if (presetType === 'u-shape') {
    // Horseshoe U-shape
    // Keep outer borders, disable center
    for (let r = 2; r <= STATE.rows; r++) {
      for (let c = 2; c < STATE.cols; c++) {
        const seatNum = (r - 1) * STATE.cols + c;
        STATE.disabledSeats.add(seatNum);
      }
    }
  }

  saveProfileData();
  renderConfigGrid();
  updateLayoutStats();
}

function renderConfigGrid() {
  const grid = document.getElementById('interactive-grid');
  grid.innerHTML = '';
  grid.style.setProperty('--grid-rows', STATE.rows);
  grid.style.setProperty('--grid-cols', STATE.cols);

  const totalSeats = STATE.rows * STATE.cols;
  for (let i = 1; i <= totalSeats; i++) {
    const cell = document.createElement('div');
    cell.className = 'grid-cell';
    
    const isDisabled = STATE.disabledSeats.has(i);
    if (isDisabled) {
      cell.classList.add('cell-disabled');
    }

    const label = document.createElement('span');
    label.className = 'grid-cell-label';
    label.innerText = `${i}번`;
    cell.appendChild(label);

    const status = document.createElement('span');
    status.className = 'grid-cell-status';
    status.innerText = isDisabled ? '통로' : '활성';
    cell.appendChild(status);

    // Click handler to toggle disabled/enabled state
    cell.addEventListener('click', () => {
      synth.playTick();
      if (STATE.disabledSeats.has(i)) {
        STATE.disabledSeats.delete(i);
        cell.classList.remove('cell-disabled');
        status.innerText = '활성';
      } else {
        // Remove pin seats on this seat if any
        STATE.students.forEach(s => {
          if (s.pinSeat === i) s.pinSeat = null;
        });
        STATE.disabledSeats.add(i);
        cell.classList.add('cell-disabled');
        status.innerText = '통로';
      }
      saveProfileData();
      updateLayoutStats();
    });

    grid.appendChild(cell);
  }
}

function updateLayoutStats() {
  const total = STATE.rows * STATE.cols;
  const active = total - STATE.disabledSeats.size;
  
  document.getElementById('stat-total-desks').innerText = total;
  document.getElementById('stat-active-seats').innerText = active;
  document.querySelectorAll('#stat-student-count').forEach(el => el.innerText = STATE.students.length);

  const alertBox = document.getElementById('layout-alert');
  if (active < STATE.students.length) {
    alertBox.style.display = 'flex';
    lucide.createIcons();
  } else {
    alertBox.style.display = 'none';
  }
}

// 9. DIALOG FORM FOR CONSTRAINTS
function openConstraintDialog(student) {
  STATE.activeConstraintStudentId = student.id;
  
  const title = document.getElementById('constraint-dialog-title');
  title.innerText = `${student.number}번 [${student.name}] 학생 제약 조건 설정`;

  // 1. Pinned seats settings
  const chkPin = document.getElementById('chk-pin-seat');
  const selectPin = document.getElementById('select-pin-seat');
  
  chkPin.checked = !!student.pinSeat;
  document.getElementById('pin-seat-selector-wrapper').style.display = student.pinSeat ? 'block' : 'none';

  // Fill seat options
  selectPin.innerHTML = '';
  const totalSeats = STATE.rows * STATE.cols;
  for (let i = 1; i <= totalSeats; i++) {
    if (!STATE.disabledSeats.has(i)) {
      const opt = document.createElement('option');
      opt.value = i;
      opt.innerText = `${i}번 좌석`;
      if (student.pinSeat === i) opt.selected = true;
      selectPin.appendChild(opt);
    }
  }

  // 2. Bad partner settings
  const chkAvoid = document.getElementById('chk-avoid-partner');
  const selectAvoid = document.getElementById('select-avoid-partners');

  chkAvoid.checked = student.avoidPartners && student.avoidPartners.length > 0;
  document.getElementById('avoid-partner-selector-wrapper').style.display = (student.avoidPartners && student.avoidPartners.length > 0) ? 'block' : 'none';

  // Fill student list options
  selectAvoid.innerHTML = '';
  STATE.students.forEach(s => {
    if (s.id !== student.id) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.innerText = `${s.number}번 ${s.name}`;
      if (student.avoidPartners && student.avoidPartners.includes(s.id)) opt.selected = true;
      selectAvoid.appendChild(opt);
    }
  });

  document.getElementById('constraint-dialog').style.display = 'flex';
}

function closeConstraintDialog() {
  document.getElementById('constraint-dialog').style.display = 'none';
  STATE.activeConstraintStudentId = null;
}

function saveConstraintForm() {
  const student = STATE.students.find(s => s.id === STATE.activeConstraintStudentId);
  if (!student) return;

  // Pin Seat
  const chkPin = document.getElementById('chk-pin-seat');
  if (chkPin.checked) {
    const pin = parseInt(document.getElementById('select-pin-seat').value);
    
    // Check conflicts (is someone else pinned here?)
    const conflict = STATE.students.find(s => s.id !== student.id && s.pinSeat === pin);
    if (conflict) {
      alert(`이미 ${conflict.name} 학생이 ${pin}번 좌석에 고정 설정되어 있습니다. 먼저 해제해 주세요.`);
      return;
    }
    student.pinSeat = pin;
  } else {
    student.pinSeat = null;
  }

  // Avoid Partners
  const chkAvoid = document.getElementById('chk-avoid-partner');
  if (chkAvoid.checked) {
    const select = document.getElementById('select-avoid-partners');
    const selectedIds = Array.from(select.selectedOptions).map(opt => opt.value);
    student.avoidPartners = selectedIds;
  } else {
    student.avoidPartners = [];
  }

  saveProfileData();
  renderStudentTable();
  closeConstraintDialog();
}

// 10. STEP 3: DRAWING ANIMATIONS & CONTROLLERS
function setupDrawScreen() {
  // Switch to animation sub-view
  document.getElementById('draw-mode-selection').classList.remove('active');
  document.getElementById('draw-animation-screen').classList.add('active');

  // Load Solver
  let solution;
  try {
    const solver = new SeatResolver(STATE.students, STATE.rows, STATE.cols, STATE.disabledSeats);
    solution = solver.solve();
  } catch (err) {
    synth.playBuzzer();
    alert(err.message);
    navigateToStep(2);
    return;
  }

  // Parse result from solver to active sequences
  // Solution is a mapping: seatNum (int) -> student object
  STATE.drawResults = solution;
  saveProfileData();

  // Create random order sequence list to show in animation (except for Instant)
  const resultsList = [];
  for (const seatStr in solution) {
    if (seatStr === '_relaxed') continue;
    resultsList.push({
      seatNum: parseInt(seatStr),
      student: solution[seatStr]
    });
  }

  // Shuffle sequence to make drawing exciting
  const solver = new SeatResolver([], 0, 0, new Set());
  solver.shuffle(resultsList);

  STATE.drawSequence = resultsList;
  STATE.drawIndex = 0;
  STATE.isDrawing = true;
  STATE.drawPaused = false;
  
  // Update buttons
  const playBtn = document.getElementById('btn-draw-play-pause');
  playBtn.style.display = 'inline-flex';
  playBtn.innerHTML = '<i data-lucide="pause"></i> 일시정지';
  lucide.createIcons();

  // Initial draw progress stats
  document.getElementById('draw-total-count').innerText = STATE.drawSequence.length;
  document.getElementById('draw-progress-count').innerText = '0';
  document.getElementById('draw-progress-fill').style.width = '0%';
  document.getElementById('announcer-name').innerText = '대기 중...';
  document.getElementById('announcer-seat').innerText = '배정될 좌석: -';

  // Render static empty layout on the drawing-grid
  renderDrawingClassroomGrid();

  // Reset visualizer view containers
  document.getElementById('spinner-container').style.display = 'none';
  document.getElementById('slot-machine-container').style.display = 'none';
  document.getElementById('cards-grid-container').style.display = 'none';
  document.getElementById('instant-start-view').style.display = 'none';

  // Start specific draw mode animation loops
  if (STATE.drawMode === 'instant') {
    playBtn.style.display = 'none'; // No pause/play for instant
    document.getElementById('draw-mode-title').innerText = '즉시 전체 무작위 배치';
    document.getElementById('instant-start-view').style.display = 'block';
    
    // Trigger button binding
    document.getElementById('btn-trigger-instant').onclick = () => {
      synth.playSuccess();
      skipDrawing();
    };
  } else if (STATE.drawMode === 'sequential') {
    document.getElementById('draw-mode-title').innerText = '순차 명렬 추첨 배치';
    document.getElementById('slot-machine-container').style.display = 'flex';
    startSequentialDraw();
  } else if (STATE.drawMode === 'roulette') {
    document.getElementById('draw-mode-title').innerText = '룰렛 당첨판 추첨';
    document.getElementById('spinner-container').style.display = 'flex';
    startRouletteDraw();
  } else if (STATE.drawMode === 'cards') {
    document.getElementById('draw-mode-title').innerText = '미스터리 카드 뒤집기';
    document.getElementById('cards-grid-container').style.display = 'grid';
    // Hide controls for manual card clicks
    playBtn.style.display = 'none';
    startCardsDraw();
  }
}

function stopDrawing() {
  STATE.isDrawing = false;
  if (STATE.drawTimer) {
    clearTimeout(STATE.drawTimer);
    STATE.drawTimer = null;
  }
}

function toggleDrawPause() {
  if (!STATE.isDrawing) return;
  STATE.drawPaused = !STATE.drawPaused;
  const playBtn = document.getElementById('btn-draw-play-pause');
  
  if (STATE.drawPaused) {
    playBtn.innerHTML = '<i data-lucide="play"></i> 계속진행';
  } else {
    playBtn.innerHTML = '<i data-lucide="pause"></i> 일시정지';
    // Resume trigger
    if (STATE.drawMode === 'sequential') {
      runSequentialStep();
    } else if (STATE.drawMode === 'roulette') {
      runRouletteStep();
    }
  }
  lucide.createIcons();
}

function skipDrawing() {
  stopDrawing();
  
  // Place all instantly
  STATE.drawSequence.forEach(item => {
    placeStudentOnDrawGrid(item.student, item.seatNum);
  });
  
  document.getElementById('draw-progress-count').innerText = STATE.drawSequence.length;
  document.getElementById('draw-progress-fill').style.width = '100%';
  
  setTimeout(() => {
    navigateToStep(4);
  }, 600);
}

// Draw static template on drawing grid
function renderDrawingClassroomGrid() {
  const grid = document.getElementById('drawing-grid');
  grid.innerHTML = '';
  grid.style.setProperty('--grid-rows', STATE.rows);
  grid.style.setProperty('--grid-cols', STATE.cols);

  const totalSeats = STATE.rows * STATE.cols;
  for (let i = 1; i <= totalSeats; i++) {
    const cell = document.createElement('div');
    cell.className = 'grid-cell';
    cell.id = `draw-cell-${i}`;
    
    if (STATE.disabledSeats.has(i)) {
      cell.classList.add('cell-disabled');
      cell.innerHTML = '<span class="grid-cell-label">통로</span>';
    } else {
      cell.innerHTML = `<span class="grid-cell-label">${i}번</span>`;
    }
    grid.appendChild(cell);
  }
}

function placeStudentOnDrawGrid(student, seatNum) {
  const cell = document.getElementById(`draw-cell-${seatNum}`);
  if (cell) {
    cell.className = 'grid-cell cell-reveal';
    cell.innerHTML = `
      <div class="seat-student-number">${student.number}번</div>
      <div class="seat-student-name">${student.name}</div>
    `;
  }
}

// A. SEQUENTIAL DRAW MODE
function startSequentialDraw() {
  synth.playDrumroll(1.2);
  runSequentialStep();
}

function runSequentialStep() {
  if (STATE.drawPaused || !STATE.isDrawing) return;

  if (STATE.drawIndex >= STATE.drawSequence.length) {
    synth.playSuccess();
    setTimeout(() => navigateToStep(4), 1200);
    return;
  }

  const activeReveal = STATE.drawSequence[STATE.drawIndex];
  const activeStudent = activeReveal.student;
  const activeSeat = activeReveal.seatNum;

  // Visual slot roll animation for 1 second
  const reelText = document.getElementById('slot-active-text');
  reelText.classList.add('spinning');
  
  let ticks = 0;
  const tickInterval = setInterval(() => {
    synth.playTick();
    const tempStudent = STATE.students[Math.floor(Math.random() * STATE.students.length)];
    reelText.innerText = tempStudent.name;
    ticks++;
    
    if (ticks > 8) {
      clearInterval(tickInterval);
      reelText.classList.remove('spinning');
      reelText.innerText = activeStudent.name;
      
      // Update Announcer
      document.getElementById('announcer-name').innerText = activeStudent.name;
      document.getElementById('announcer-seat').innerText = `배정될 좌석: ${activeSeat}번`;
      
      // Flash target seat on classroom grid
      const cell = document.getElementById(`draw-cell-${activeSeat}`);
      if (cell) cell.classList.add('cell-highlight');

      setTimeout(() => {
        if (cell) cell.classList.remove('cell-highlight');
        placeStudentOnDrawGrid(activeStudent, activeSeat);
        
        // Progress bar updates
        STATE.drawIndex++;
        const pct = (STATE.drawIndex / STATE.drawSequence.length) * 100;
        document.getElementById('draw-progress-count').innerText = STATE.drawIndex;
        document.getElementById('draw-progress-fill').style.width = `${pct}%`;
        
        // Schedule next step
        STATE.drawTimer = setTimeout(runSequentialStep, 1000);
      }, 800);
    }
  }, 100);
}

// B. ROULETTE DRAW MODE
let rouletteAngle = 0;
let rouletteSpeed = 0;
let rouletteSpinning = false;
let rouletteLandingIndex = 0;

function startRouletteDraw() {
  rouletteAngle = 0;
  drawRouletteWheel();
  runRouletteStep();
}

function drawRouletteWheel() {
  const canvas = document.getElementById('roulette-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const r = cx - 15;

  ctx.clearRect(0,0,w,h);

  // Remaining undrawn students
  const remaining = STATE.drawSequence.slice(STATE.drawIndex);
  if (remaining.length === 0) return;

  const sliceAngle = (2 * Math.PI) / remaining.length;

  for (let i = 0; i < remaining.length; i++) {
    const startAngle = rouletteAngle + i * sliceAngle;
    const endAngle = startAngle + sliceAngle;
    
    // Wedge Color alternating
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#1b1437' : '#2d225c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Draw text names
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(startAngle + sliceAngle / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = i === rouletteLandingIndex && rouletteSpinning ? '#00ffcc' : '#f5f4fa';
    ctx.font = remaining.length > 20 ? 'bold 11px Outfit' : 'bold 14px Outfit';
    ctx.fillText(remaining[i].student.name, r - 25, 5);
    ctx.restore();
  }

  // Draw Center pin
  ctx.beginPath();
  ctx.arc(cx, cy, 25, 0, 2 * Math.PI);
  ctx.fillStyle = '#0d0a1b';
  ctx.fill();
  ctx.strokeStyle = '#00ffcc';
  ctx.lineWidth = 3;
  ctx.stroke();
}

function runRouletteStep() {
  if (STATE.drawPaused || !STATE.isDrawing) return;

  if (STATE.drawIndex >= STATE.drawSequence.length) {
    synth.playSuccess();
    setTimeout(() => navigateToStep(4), 1200);
    return;
  }

  const remaining = STATE.drawSequence.slice(STATE.drawIndex);
  
  // Start spin animation
  rouletteSpeed = 0.4 + Math.random() * 0.3; // Random force
  rouletteSpinning = true;
  synth.playDrumroll(2.2);

  let lastTickAngle = 0;
  const sliceAngle = (2 * Math.PI) / remaining.length;

  function animateSpin() {
    if (!STATE.isDrawing) return;
    
    rouletteAngle += rouletteSpeed;
    rouletteSpeed *= 0.975; // Friction

    // Check Ticks
    if (Math.abs(rouletteAngle - lastTickAngle) > sliceAngle) {
      synth.playTick();
      lastTickAngle = rouletteAngle;
    }

    // Identify landing sector (at 12 o'clock, which is -Math.PI / 2)
    // Wheel rotates clockwise, so pointer points to: (1.5 * Math.PI - rouletteAngle) % (2 * Math.PI)
    let pointerPos = (1.5 * Math.PI - rouletteAngle) % (2 * Math.PI);
    if (pointerPos < 0) pointerPos += 2 * Math.PI;
    rouletteLandingIndex = Math.floor(pointerPos / sliceAngle) % remaining.length;

    drawRouletteWheel();

    if (rouletteSpeed < 0.003) {
      // Stopped spinning
      rouletteSpinning = false;
      const winnerReveal = remaining[rouletteLandingIndex];
      
      // Update Announcer
      document.getElementById('announcer-name').innerText = winnerReveal.student.name;
      document.getElementById('announcer-seat').innerText = `배정될 좌석: ${winnerReveal.seatNum}번`;

      // Highlight cell
      const cell = document.getElementById(`draw-cell-${winnerReveal.seatNum}`);
      if (cell) cell.classList.add('cell-highlight');

      setTimeout(() => {
        if (cell) cell.classList.remove('cell-highlight');
        placeStudentOnDrawGrid(winnerReveal.student, winnerReveal.seatNum);

        // Remove winner from drawing list sequence
        // To make sequence continuous, we swap selected winner item to current drawIndex
        const winSeqIdx = STATE.drawSequence.findIndex(item => item.student.id === winnerReveal.student.id);
        const temp = STATE.drawSequence[STATE.drawIndex];
        STATE.drawSequence[STATE.drawIndex] = STATE.drawSequence[winSeqIdx];
        STATE.drawSequence[winSeqIdx] = temp;

        STATE.drawIndex++;
        const pct = (STATE.drawIndex / STATE.drawSequence.length) * 100;
        document.getElementById('draw-progress-count').innerText = STATE.drawIndex;
        document.getElementById('draw-progress-fill').style.width = `${pct}%`;

        // Re-draw wheel without winner
        rouletteAngle = 0;
        drawRouletteWheel();

        STATE.drawTimer = setTimeout(runRouletteStep, 1000);
      }, 1000);
    } else {
      requestAnimationFrame(animateSpin);
    }
  }

  requestAnimationFrame(animateSpin);
}

// C. CARD FLIP DRAW MODE
function startCardsDraw() {
  const container = document.getElementById('cards-grid-container');
  container.innerHTML = '';

  // Generate cards corresponding to drawSequence
  STATE.drawSequence.forEach((item, idx) => {
    const card = document.createElement('div');
    card.className = 'card-item';
    card.id = `card-item-${idx}`;

    card.innerHTML = `
      <div class="card-inner">
        <div class="card-front">
          <i data-lucide="help-circle"></i>
          <span class="card-front-seat">좌석 ?</span>
        </div>
        <div class="card-back">
          <span class="card-back-name">${item.student.name}</span>
          <span class="card-back-seat">${item.seatNum}번 자리</span>
        </div>
      </div>
    `;

    card.addEventListener('click', () => {
      if (card.classList.contains('flipped')) return;
      
      synth.playTick();
      card.classList.add('flipped');
      placeStudentOnDrawGrid(item.student, item.seatNum);

      // Announce name
      document.getElementById('announcer-name').innerText = item.student.name;
      document.getElementById('announcer-seat').innerText = `배정될 좌석: ${item.seatNum}번`;

      STATE.drawIndex++;
      const pct = (STATE.drawIndex / STATE.drawSequence.length) * 100;
      document.getElementById('draw-progress-count').innerText = STATE.drawIndex;
      document.getElementById('draw-progress-fill').style.width = `${pct}%`;

      if (STATE.drawIndex >= STATE.drawSequence.length) {
        setTimeout(() => {
          synth.playSuccess();
          navigateToStep(4);
        }, 1200);
      }
    });

    container.appendChild(card);
  });
  
  lucide.createIcons();
}

// 11. STEP 4: FINAL RESULTS GRID & DRAG SWAPPING
function renderFinalResultsGrid() {
  const grid = document.getElementById('final-result-grid');
  grid.innerHTML = '';
  grid.style.setProperty('--grid-rows', STATE.rows);
  grid.style.setProperty('--grid-cols', STATE.cols);

  const totalSeats = STATE.rows * STATE.cols;
  for (let i = 1; i <= totalSeats; i++) {
    const cell = document.createElement('div');
    cell.className = 'grid-cell';
    cell.setAttribute('data-seat', i);

    if (STATE.disabledSeats.has(i)) {
      cell.classList.add('cell-disabled');
      cell.innerHTML = '<span class="grid-cell-label">통로</span>';
    } else {
      const student = STATE.drawResults[i];
      if (student) {
        // Populate student
        cell.id = `final-cell-${student.id}`;
        cell.setAttribute('draggable', 'true');
        cell.innerHTML = `
          <div class="seat-student-number">${student.number}번</div>
          <div class="seat-student-name">${student.name}</div>
        `;
        
        // Add Drag Event Listeners
        cell.addEventListener('dragstart', handleDragStart);
        cell.addEventListener('dragend', handleDragEnd);
      } else {
        cell.innerHTML = `
          <span class="grid-cell-label">${i}번</span>
          <span class="grid-cell-status text-muted">빈 좌석</span>
        `;
      }

      // Add Drop targets for all active cells
      cell.addEventListener('dragover', handleDragOver);
      cell.addEventListener('dragleave', handleDragLeave);
      cell.addEventListener('drop', handleDrop);
    }
    grid.appendChild(cell);
  }

  // Initial check for layout constraints violations (helps manual corrections)
  verifyLayoutViolations();
}

function updateResultsSidebar() {
  const total = STATE.students.length;
  const activeSeats = (STATE.rows * STATE.cols) - STATE.disabledSeats.size;
  
  document.getElementById('res-total-students').innerText = total;
  document.getElementById('res-empty-seats').innerText = activeSeats - total;

  // Compare layout alerts
  const alertBox = document.getElementById('history-compare-alert');
  if (STATE.history.length > 0) {
    const previousMap = STATE.history[STATE.history.length - 1]; // last one
    let duplicates = 0;
    
    for (const seatStr in STATE.drawResults) {
      const currentStudent = STATE.drawResults[seatStr];
      const prevStudentId = previousMap[seatStr];
      if (currentStudent && prevStudentId === currentStudent.id) {
        duplicates++;
      }
    }

    if (duplicates > 0) {
      alertBox.className = 'history-comparison-status warning';
      alertBox.innerHTML = `<i data-lucide="alert-triangle"></i> 이전 배치와 비교 결과, 총 <strong>${duplicates}명</strong>의 학생이 같은 자리에 연속 배정되었습니다.`;
    } else {
      alertBox.className = 'history-comparison-status success';
      alertBox.innerHTML = `<i data-lucide="check-circle"></i> 이전 배치 대비 같은 자리에 연속 배정된 학생이 없습니다.`;
    }
  } else {
    alertBox.className = 'history-comparison-status success';
    alertBox.innerHTML = `<i data-lucide="info"></i> 로컬 저장된 이전 배치 이력이 없어 중복 비교를 건너뜁니다.`;
  }
  lucide.createIcons();
}

// HTML5 Drag and Drop Handlers
let draggedElement = null;

function handleDragStart(e) {
  draggedElement = this;
  this.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', this.getAttribute('data-seat'));
}

function handleDragEnd() {
  this.classList.remove('dragging');
  document.querySelectorAll('.final-grid .grid-cell').forEach(c => c.classList.remove('drag-over'));
  draggedElement = null;
}

function handleDragOver(e) {
  e.preventDefault();
  if (this.classList.contains('cell-disabled')) return;
  this.classList.add('drag-over');
  e.dataTransfer.dropEffect = 'move';
}

function handleDragLeave() {
  this.classList.remove('drag-over');
}

function handleDrop(e) {
  e.preventDefault();
  this.classList.remove('drag-over');
  
  if (this.classList.contains('cell-disabled')) return;

  const sourceSeat = parseInt(e.dataTransfer.getData('text/plain'));
  const targetSeat = parseInt(this.getAttribute('data-seat'));

  if (sourceSeat === targetSeat) return;

  synth.playTick();

  // Exchange students in drawResults mapping
  const sourceStudent = STATE.drawResults[sourceSeat];
  const targetStudent = STATE.drawResults[targetSeat];

  if (sourceStudent) {
    STATE.drawResults[targetSeat] = sourceStudent;
  } else {
    delete STATE.drawResults[targetSeat];
  }

  if (targetStudent) {
    STATE.drawResults[sourceSeat] = targetStudent;
  } else {
    delete STATE.drawResults[sourceSeat];
  }

  saveProfileData();
  renderFinalResultsGrid();
  updateResultsSidebar();
}

// Highlight cells that break constraints on the results screen
function verifyLayoutViolations() {
  const solver = new SeatResolver(STATE.students, STATE.rows, STATE.cols, STATE.disabledSeats);
  let violations = 0;

  for (const seatStr in STATE.drawResults) {
    const seatNum = parseInt(seatStr);
    const student = STATE.drawResults[seatStr];
    if (!student) continue;

    // Check fixed seat constraints
    if (student.pinSeat && student.pinSeat !== seatNum) {
      violations++;
      markViolator(seatNum);
      continue;
    }

    // Check dislikes
    for (const otherSeatStr in STATE.drawResults) {
      const otherSeatNum = parseInt(otherSeatStr);
      const otherStudent = STATE.drawResults[otherSeatStr];
      if (otherSeatNum === seatNum || !otherStudent) continue;

      if (solver.areNeighbors(seatNum, otherSeatNum)) {
        if (student.avoidPartners && student.avoidPartners.includes(otherStudent.id)) {
          violations++;
          markViolator(seatNum);
          markViolator(otherSeatNum);
        }
      }
    }
  }

  if (violations > 0) {
    console.warn(`자리 수동 배치 중 제약조건 위반 ${violations}건 발생.`);
  }
}

function markViolator(seatNum) {
  const cell = document.querySelector(`.final-grid .grid-cell[data-seat="${seatNum}"]`);
  if (cell) cell.classList.add('constraint-violator');
}

// Save current results map to history comparison list
function saveToHistory() {
  const map = {};
  for (const seatStr in STATE.drawResults) {
    map[seatStr] = STATE.drawResults[seatStr].id;
  }
  
  STATE.history.push(map);
  // Cap history at 5 records to save localStorage size
  if (STATE.history.length > 5) {
    STATE.history.shift();
  }
  
  saveProfileData();
  alert('현재 배치를 이전 기록에 추가했습니다. 다음 추첨 시 중복 방지 판정에 사용됩니다.');
  updateResultsSidebar();
}

// 12. CANVAS EXPORT (Save Seat Layout as High-Res PNG)
function exportLayoutAsImage() {
  const canvas = document.createElement('canvas');
  const scale = 2; // For high DPI resolutions
  const cellW = 120 * scale;
  const cellH = 85 * scale;
  const gap = 12 * scale;
  const paddingX = 40 * scale;
  const paddingY = 50 * scale;

  const gridW = STATE.cols * cellW + (STATE.cols - 1) * gap;
  const gridH = STATE.rows * cellH + (STATE.rows - 1) * gap;

  canvas.width = gridW + paddingX * 2;
  canvas.height = gridH + paddingY * 2 + 120 * scale; // Extra header space

  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#0d0a1b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header Title
  const activeProfileName = document.getElementById('profile-select').options[document.getElementById('profile-select').selectedIndex].text;
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${24 * scale}px Outfit, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('Classroom Seat Arrangement', canvas.width / 2, 45 * scale);
  
  ctx.fillStyle = '#00ffcc';
  ctx.font = `${14 * scale}px Outfit, sans-serif`;
  ctx.fillText(`${activeProfileName} • ${new Date().toLocaleDateString('ko-KR')}`, canvas.width / 2, 70 * scale);

  // Teacher desk representation
  const deskW = 180 * scale;
  const deskH = 35 * scale;
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 1 * scale;
  ctx.fillRect((canvas.width - deskW) / 2, 105 * scale, deskW, deskH);
  ctx.strokeRect((canvas.width - deskW) / 2, 105 * scale, deskW, deskH);
  
  ctx.fillStyle = '#b3afd2';
  ctx.font = `bold ${12 * scale}px Noto Sans KR, sans-serif`;
  ctx.fillText('교  탁 (칠 판)', canvas.width / 2, 126 * scale);

  // Draw Grid Cells
  const gridStartY = 170 * scale;
  for (let r = 0; r < STATE.rows; r++) {
    for (let c = 0; c < STATE.cols; c++) {
      const seatNum = r * STATE.cols + c + 1;
      const x = paddingX + c * (cellW + gap);
      const y = gridStartY + r * (cellH + gap);

      const isDisabled = STATE.disabledSeats.has(seatNum);

      if (isDisabled) {
        // Disabled corridor
        ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
        ctx.strokeStyle = 'rgba(255,255,255,0.03)';
        ctx.fillRect(x, y, cellW, cellH);
        ctx.strokeRect(x, y, cellW, cellH);
        
        ctx.fillStyle = '#726e95';
        ctx.font = `${11 * scale}px Noto Sans KR, sans-serif`;
        ctx.fillText('통로', x + cellW / 2, y + cellH / 2 + 4 * scale);
      } else {
        // Active Seat
        const student = STATE.drawResults[seatNum];
        ctx.fillStyle = 'rgba(20, 16, 38, 0.8)';
        ctx.strokeStyle = 'rgba(255,255,255,0.1)';
        ctx.fillRect(x, y, cellW, cellH);
        ctx.strokeRect(x, y, cellW, cellH);

        // Seat Number Label
        ctx.fillStyle = '#726e95';
        ctx.font = `bold ${10 * scale}px Outfit, sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(`${seatNum}`, x + 8 * scale, y + 16 * scale);

        if (student) {
          // Student details
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffffff';
          ctx.font = `bold ${14 * scale}px Noto Sans KR, sans-serif`;
          ctx.fillText(student.name, x + cellW / 2, y + cellH / 2 + 6 * scale);

          ctx.fillStyle = '#726e95';
          ctx.font = `${10 * scale}px Outfit, sans-serif`;
          ctx.fillText(`No. ${student.number}`, x + cellW / 2, y + cellH - 10 * scale);
        } else {
          // Empty active seat
          ctx.textAlign = 'center';
          ctx.fillStyle = '#726e95';
          ctx.font = `italic ${11 * scale}px Noto Sans KR, sans-serif`;
          ctx.fillText('공석', x + cellW / 2, y + cellH / 2 + 4 * scale);
        }
      }
    }
  }

  // Trigger Image Download
  const link = document.createElement('a');
  link.download = `Seat_Arrangement_${activeProfileName.replace(/\s+/g, '_')}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
