class BackendAdvancedDetector {
    constructor() {
        this.apiBase = 'http://localhost:3000/api';
        this.token = localStorage.getItem('authToken');
        this.initializeElements();
        this.attachEventListeners();
        this.files = [];
        this.settings = {
            sensitivity: 'medium',
            confidenceThreshold: 75,
            analysisMode: 'standard',
            outputFormat: 'detailed',
            autoDetect: true,
            realTime: false,
            saveHistory: false,
            autoReport: false
        };
    }

    initializeElements() {
        this.uploadArea = document.getElementById('uploadArea');
        this.fileInput = document.getElementById('fileInput');
        this.fileList = document.getElementById('fileList');
        this.batchProcessBtn = document.getElementById('batchProcessBtn');
        this.previewArea = document.getElementById('previewArea');
        this.analysisProgress = document.getElementById('analysisProgress');
        this.progressBar = document.getElementById('progressBar');
        this.analysisStatus = document.getElementById('analysisStatus');
        this.results = document.getElementById('results');
        this.resultsContainer = document.getElementById('resultsContainer');
        
        // Settings elements
        this.sensitivityLevel = document.getElementById('sensitivityLevel');
        this.confidenceThreshold = document.getElementById('confidenceThreshold');
        this.thresholdValue = document.getElementById('thresholdValue');
        this.analysisMode = document.getElementById('analysisMode');
        this.outputFormat = document.getElementById('outputFormat');
        this.autoDetect = document.getElementById('autoDetect');
        this.realTime = document.getElementById('realTime');
        this.saveHistory = document.getElementById('saveHistory');
        this.autoReport = document.getElementById('autoReport');
    }

    attachEventListeners() {
        // Upload area events
        this.uploadArea.addEventListener('click', () => this.fileInput.click());
        this.uploadArea.addEventListener('dragover', this.handleDragOver.bind(this));
        this.uploadArea.addEventListener('dragleave', this.handleDragLeave.bind(this));
        this.uploadArea.addEventListener('drop', this.handleDrop.bind(this));

        // File input events
        this.fileInput.addEventListener('change', this.handleFileSelect.bind(this));

        // Batch processing
        this.batchProcessBtn.addEventListener('click', this.processBatch.bind(this));

        // Settings changes
        this.sensitivityLevel.addEventListener('change', this.updateSettings.bind(this));
        this.confidenceThreshold.addEventListener('input', this.updateThreshold.bind(this));
        this.analysisMode.addEventListener('change', this.updateSettings.bind(this));
        this.outputFormat.addEventListener('change', this.updateSettings.bind(this));
        this.autoDetect.addEventListener('change', this.updateSettings.bind(this));
        this.realTime.addEventListener('change', this.updateSettings.bind(this));
        this.saveHistory.addEventListener('change', this.updateSettings.bind(this));
        this.autoReport.addEventListener('change', this.updateSettings.bind(this));

        // Smooth scrolling
        document.querySelectorAll('a[href^="#"]').forEach(anchor => {
            anchor.addEventListener('click', function (e) {
                e.preventDefault();
                const target = document.querySelector(this.getAttribute('href'));
                if (target) {
                    target.scrollIntoView({ behavior: 'smooth' });
                }
            });
        });

        // Check authentication on load
        this.checkAuthentication();
    }

    async checkAuthentication() {
        const token = localStorage.getItem('authToken');
        if (!token) {
            this.showLoginModal();
        } else {
            try {
                const response = await this.apiCall('/auth/me', 'GET');
                this.currentUser = response.data.user;
                this.updateUserInterface();
            } catch (error) {
                console.error('Authentication check failed:', error);
                localStorage.removeItem('authToken');
                this.showLoginModal();
            }
        }
    }

    showLoginModal() {
        // Create login modal
        const modal = document.createElement('div');
        modal.className = 'fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50';
        modal.innerHTML = `
            <div class="bg-white rounded-lg p-8 max-w-md w-full">
                <h2 class="text-2xl font-bold mb-6">Login to DeepFake Detector</h2>
                <form id="loginForm">
                    <div class="mb-4">
                        <label class="block text-sm font-medium text-gray-700 mb-2">Email</label>
                        <input type="email" id="loginEmail" class="w-full border border-gray-300 rounded-lg px-3 py-2" required>
                    </div>
                    <div class="mb-6">
                        <label class="block text-sm font-medium text-gray-700 mb-2">Password</label>
                        <input type="password" id="loginPassword" class="w-full border border-gray-300 rounded-lg px-3 py-2" required>
                    </div>
                    <button type="submit" class="w-full bg-purple-600 text-white py-2 rounded-lg hover:bg-purple-700 transition">
                        Login
                    </button>
                </form>
                <p class="mt-4 text-center text-sm text-gray-600">
                    Don't have an account? <a href="#" id="showRegister" class="text-purple-600 hover:underline">Register</a>
                </p>
            </div>
        `;
        
        document.body.appendChild(modal);
        
        // Handle login form
        document.getElementById('loginForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.login();
        });
        
        // Handle register link
        document.getElementById('showRegister').addEventListener('click', (e) => {
            e.preventDefault();
            modal.remove();
            this.showRegisterModal();
        });
    }

    showRegisterModal() {
        const modal = document.createElement('div');
        modal.className = 'fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50';
        modal.innerHTML = `
            <div class="bg-white rounded-lg p-8 max-w-md w-full">
                <h2 class="text-2xl font-bold mb-6">Register for DeepFake Detector</h2>
                <form id="registerForm">
                    <div class="mb-4">
                        <label class="block text-sm font-medium text-gray-700 mb-2">Username</label>
                        <input type="text" id="registerUsername" class="w-full border border-gray-300 rounded-lg px-3 py-2" required>
                    </div>
                    <div class="mb-4">
                        <label class="block text-sm font-medium text-gray-700 mb-2">Email</label>
                        <input type="email" id="registerEmail" class="w-full border border-gray-300 rounded-lg px-3 py-2" required>
                    </div>
                    <div class="mb-4">
                        <label class="block text-sm font-medium text-gray-700 mb-2">Password</label>
                        <input type="password" id="registerPassword" class="w-full border border-gray-300 rounded-lg px-3 py-2" required>
                    </div>
                    <div class="mb-6">
                        <label class="block text-sm font-medium text-gray-700 mb-2">Confirm Password</label>
                        <input type="password" id="registerConfirmPassword" class="w-full border border-gray-300 rounded-lg px-3 py-2" required>
                    </div>
                    <button type="submit" class="w-full bg-purple-600 text-white py-2 rounded-lg hover:bg-purple-700 transition">
                        Register
                    </button>
                </form>
                <p class="mt-4 text-center text-sm text-gray-600">
                    Already have an account? <a href="#" id="showLogin" class="text-purple-600 hover:underline">Login</a>
                </p>
            </div>
        `;
        
        document.body.appendChild(modal);
        
        // Handle register form
        document.getElementById('registerForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.register();
        });
        
        // Handle login link
        document.getElementById('showLogin').addEventListener('click', (e) => {
            e.preventDefault();
            modal.remove();
            this.showLoginModal();
        });
    }

    async login() {
        const email = document.getElementById('loginEmail').value;
        const password = document.getElementById('loginPassword').value;

        try {
            const response = await this.apiCall('/auth/login', 'POST', { email, password });
            
            localStorage.setItem('authToken', response.data.tokens.accessToken);
            localStorage.setItem('refreshToken', response.data.tokens.refreshToken);
            
            this.currentUser = response.data.user;
            this.updateUserInterface();
            
            // Remove modal
            document.querySelector('.fixed.inset-0').remove();
            
            this.showNotification('Login successful!', 'success');
        } catch (error) {
            this.showNotification('Login failed: ' + error.message, 'error');
        }
    }

    async register() {
        const username = document.getElementById('registerUsername').value;
        const email = document.getElementById('registerEmail').value;
        const password = document.getElementById('registerPassword').value;
        const confirmPassword = document.getElementById('registerConfirmPassword').value;

        if (password !== confirmPassword) {
            this.showNotification('Passwords do not match', 'error');
            return;
        }

        try {
            const response = await this.apiCall('/auth/register', 'POST', {
                username,
                email,
                password,
                confirmPassword
            });
            
            localStorage.setItem('authToken', response.data.tokens.accessToken);
            localStorage.setItem('refreshToken', response.data.tokens.refreshToken);
            
            this.currentUser = response.data.user;
            this.updateUserInterface();
            
            // Remove modal
            document.querySelector('.fixed.inset-0').remove();
            
            this.showNotification('Registration successful!', 'success');
        } catch (error) {
            this.showNotification('Registration failed: ' + error.message, 'error');
        }
    }

    updateUserInterface() {
        // Update UI with user info
        const userDisplay = document.getElementById('userDisplay');
        if (userDisplay) {
            userDisplay.innerHTML = `
                <div class="flex items-center space-x-2">
                    <span class="text-sm text-gray-600">Welcome, ${this.currentUser.username}</span>
                    <span class="px-2 py-1 bg-purple-100 text-purple-800 rounded-full text-xs">
                        ${this.currentUser.plan.toUpperCase()}
                    </span>
                    <button onclick="detector.logout()" class="text-red-600 hover:text-red-800 text-sm">
                        Logout
                    </button>
                </div>
            `;
        }
    }

    logout() {
        localStorage.removeItem('authToken');
        localStorage.removeItem('refreshToken');
        this.currentUser = null;
        location.reload();
    }

    async apiCall(endpoint, method = 'GET', data = null, isFormData = false) {
        const url = `${this.apiBase}${endpoint}`;
        const options = {
            method,
            headers: {}
        };

        if (this.token) {
            options.headers.Authorization = `Bearer ${this.token}`;
        }

        if (!isFormData && data) {
            options.headers['Content-Type'] = 'application/json';
            options.body = JSON.stringify(data);
        } else if (isFormData && data) {
            options.body = data;
        }

        const response = await fetch(url, options);
        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error?.message || 'API call failed');
        }

        return result;
    }

    handleDragOver(e) {
        e.preventDefault();
        this.uploadArea.classList.add('dragover');
    }

    handleDragLeave(e) {
        e.preventDefault();
        this.uploadArea.classList.remove('dragover');
    }

    handleDrop(e) {
        e.preventDefault();
        this.uploadArea.classList.remove('dragover');
        
        const files = Array.from(e.dataTransfer.files);
        this.addFiles(files);
    }

    handleFileSelect(e) {
        const files = Array.from(e.target.files);
        this.addFiles(files);
    }

    addFiles(newFiles) {
        const validTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/avi', 'video/webm', 'video/mov'];
        const maxSize = 100 * 1024 * 1024; // 100MB

        newFiles.forEach(file => {
            if (!validTypes.includes(file.type)) {
                this.showNotification(`Invalid file type: ${file.name}`, 'error');
                return;
            }

            if (file.size > maxSize) {
                this.showNotification(`File too large: ${file.name}`, 'error');
                return;
            }

            const fileObj = {
                id: Date.now() + Math.random(),
                file: file,
                name: file.name,
                size: this.formatFileSize(file.size),
                type: file.type,
                status: 'pending',
                result: null
            };

            this.files.push(fileObj);
        });

        this.updateFileList();
        this.batchProcessBtn.disabled = this.files.length === 0;

        // Auto-detect if enabled
        if (this.settings.autoDetect && this.files.length === 1) {
            setTimeout(() => this.processBatch(), 500);
        }
    }

    updateFileList() {
        this.fileList.innerHTML = this.files.map(fileObj => `
            <div class="bg-gray-50 rounded-lg p-3 flex items-center justify-between">
                <div class="flex items-center space-x-3">
                    <i class="fas ${fileObj.type.startsWith('image/') ? 'fa-image' : 'fa-video'} text-gray-600"></i>
                    <div>
                        <div class="font-medium text-gray-800 text-sm">${fileObj.name}</div>
                        <div class="text-xs text-gray-500">${fileObj.size}</div>
                    </div>
                </div>
                <div class="flex items-center space-x-2">
                    <span class="status-indicator px-2 py-1 rounded-full text-xs font-medium ${this.getStatusClass(fileObj.status)}">
                        ${fileObj.status}
                    </span>
                    <button onclick="detector.removeFile('${fileObj.id}')" class="text-red-500 hover:text-red-700">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
            </div>
        `).join('');
    }

    getStatusClass(status) {
        switch (status) {
            case 'pending': return 'bg-gray-200 text-gray-700';
            case 'processing': return 'bg-blue-200 text-blue-700';
            case 'completed': return 'bg-green-200 text-green-700';
            case 'error': return 'bg-red-200 text-red-700';
            default: return 'bg-gray-200 text-gray-700';
        }
    }

    removeFile(fileId) {
        this.files = this.files.filter(f => f.id != fileId);
        this.updateFileList();
        this.batchProcessBtn.disabled = this.files.length === 0;
    }

    async processBatch() {
        if (this.files.length === 0) return;

        this.showAnalysisProgress();
        this.hideResults();

        try {
            // Create FormData for file upload
            const formData = new FormData();
            
            this.files.forEach(fileObj => {
                formData.append('files', fileObj.file);
            });

            // Add analysis options
            formData.append('sensitivity', this.settings.sensitivity);
            formData.append('confidenceThreshold', this.settings.confidenceThreshold);
            formData.append('analysisMode', this.settings.analysisMode);
            formData.append('outputFormat', this.settings.outputFormat);

            // Update file status
            this.files.forEach(fileObj => {
                fileObj.status = 'processing';
            });
            this.updateFileList();

            let response;
            
            if (this.settings.realTime && this.files.length === 1) {
                // Use real-time analysis for single file
                response = await this.realTimeAnalysis(formData);
            } else {
                // Use batch analysis
                response = await this.batchAnalysis(formData);
            }

            this.displayResults(response);

        } catch (error) {
            console.error('Analysis error:', error);
            this.showNotification('Analysis failed: ' + error.message, 'error');
            
            // Update file status to error
            this.files.forEach(fileObj => {
                if (fileObj.status === 'processing') {
                    fileObj.status = 'error';
                }
            });
            this.updateFileList();
        } finally {
            this.hideAnalysisProgress();
        }
    }

    async batchAnalysis(formData) {
        const response = await this.apiCall('/analyze/batch', 'POST', formData, true);
        
        if (response.success) {
            // Poll for batch completion
            return await this.pollBatchStatus(response.batchId);
        }
        
        throw new Error('Batch analysis failed');
    }

    async realTimeAnalysis(formData) {
        return new Promise((resolve, reject) => {
            const eventSource = new EventSource(`${this.apiBase}/analyze/realtime`, {
                method: 'POST',
                body: formData,
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            eventSource.onmessage = (event) => {
                const data = JSON.parse(event.data);
                
                if (data.stage === 'completed') {
                    eventSource.close();
                    resolve(data.analysis);
                } else if (data.stage === 'error') {
                    eventSource.close();
                    reject(new Error(data.error));
                } else {
                    // Update progress
                    this.updateProgress(data.progress, data.message);
                }
            };

            eventSource.onerror = (error) => {
                eventSource.close();
                reject(new Error('Real-time analysis failed'));
            };
        });
    }

    async pollBatchStatus(batchId) {
        const maxAttempts = 60; // 5 minutes max
        let attempts = 0;

        while (attempts < maxAttempts) {
            const status = await this.apiCall(`/analyze/batch/${batchId}/status`);
            
            this.updateProgress(status.progress, `Processing batch... ${status.completedFiles}/${status.totalFiles} files`);
            
            if (status.status === 'completed') {
                return status.results;
            } else if (status.status === 'failed') {
                throw new Error('Batch processing failed');
            }
            
            await new Promise(resolve => setTimeout(resolve, 5000)); // Wait 5 seconds
            attempts++;
        }
        
        throw new Error('Batch processing timeout');
    }

    showPreview(fileObj) {
        const reader = new FileReader();
        reader.onload = (e) => {
            if (fileObj.type.startsWith('image/')) {
                this.previewArea.innerHTML = `<img src="${e.target.result}" class="max-h-full max-w-full rounded-lg shadow-lg">`;
            } else {
                this.previewArea.innerHTML = `
                    <video src="${e.target.result}" class="max-h-full max-w-full rounded-lg shadow-lg" controls>
                        Your browser does not support the video tag.
                    </video>
                `;
            }
        };
        reader.readAsDataURL(fileObj.file);
    }

    displayResults(results) {
        let resultsHTML = '<div class="space-y-6">';
        
        const resultsArray = Array.isArray(results) ? results : [results];
        
        resultsArray.forEach(result => {
            const threatClass = this.getThreatClass(result.threatLevel || 'medium');
            
            resultsHTML += `
                <div class="border rounded-xl p-6 ${threatClass}">
                    <div class="flex items-center justify-between mb-4">
                        <div>
                            <h4 class="text-xl font-bold text-gray-800">${result.filename || 'Unknown File'}</h4>
                            <p class="text-sm text-gray-600">Analysis completed</p>
                        </div>
                        <div class="text-right">
                            <div class="text-3xl font-bold ${result.isDeepfake ? 'text-red-600' : 'text-green-600'}">
                                ${result.confidence || 0}%
                            </div>
                            <div class="text-sm text-gray-600">Deepfake Probability</div>
                        </div>
                    </div>
                    
                    <div class="grid md:grid-cols-2 gap-4 mb-4">
                        <div class="bg-white/50 rounded-lg p-3">
                            <h5 class="font-semibold mb-2">Threat Assessment</h5>
                            <div class="flex items-center space-x-2">
                                <span class="px-3 py-1 rounded-full text-sm font-medium ${threatClass}">
                                    ${(result.threatLevel || 'medium').toUpperCase()}
                                </span>
                                <span class="text-sm text-gray-600">
                                    ${result.isDeepfake ? 'Manipulation Detected' : 'Appears Authentic'}
                                </span>
                            </div>
                        </div>
                        
                        <div class="bg-white/50 rounded-lg p-3">
                            <h5 class="font-semibold mb-2">Processing Time</h5>
                            <div class="text-lg font-bold">${(result.processingTime || 0) / 1000}s</div>
                        </div>
                    </div>
                    
                    ${result.modelScores ? `
                    <div class="grid grid-cols-4 gap-2 mb-4">
                        <div class="text-center">
                            <div class="text-lg font-bold">${result.modelScores.facial || 0}%</div>
                            <div class="text-xs text-gray-600">Facial</div>
                        </div>
                        <div class="text-center">
                            <div class="text-lg font-bold">${result.modelScores.frequency || 0}%</div>
                            <div class="text-xs text-gray-600">Frequency</div>
                        </div>
                        <div class="text-center">
                            <div class="text-lg font-bold">${result.modelScores.artifact || 0}%</div>
                            <div class="text-xs text-gray-600">Artifacts</div>
                        </div>
                        <div class="text-center">
                            <div class="text-lg font-bold">${result.modelScores.ensemble || 0}%</div>
                            <div class="text-xs text-gray-600">Ensemble</div>
                        </div>
                    </div>
                    ` : ''}
                    
                    ${result.recommendations ? `
                    <div class="bg-blue-50 rounded-lg p-4">
                        <h5 class="font-semibold text-blue-800 mb-2">
                            <i class="fas fa-lightbulb mr-2"></i>Recommendations
                        </h5>
                        <ul class="space-y-1 text-sm">
                            ${result.recommendations.slice(0, 3).map(rec => 
                                `<li class="flex items-start">
                                    <i class="fas fa-check text-blue-600 mr-2 mt-0.5"></i>
                                    <span>${rec}</span>
                                </li>`
                            ).join('')}
                        </ul>
                    </div>
                    ` : ''}
                </div>
            `;
        });
        
        resultsHTML += '</div>';
        this.resultsContainer.innerHTML = resultsHTML;
        this.results.classList.remove('hidden');
        this.results.scrollIntoView({ behavior: 'smooth', block: 'start' });

        // Update file status
        this.files.forEach(fileObj => {
            if (fileObj.status === 'processing') {
                fileObj.status = 'completed';
            }
        });
        this.updateFileList();
    }

    getThreatClass(threatLevel) {
        const classes = {
            'critical': 'bg-red-50 border-red-200',
            'high': 'bg-orange-50 border-orange-200',
            'medium': 'bg-yellow-50 border-yellow-200',
            'low': 'bg-green-50 border-green-200',
            'minimal': 'bg-green-50 border-green-200'
        };
        return classes[threatLevel] || 'bg-gray-50 border-gray-200';
    }

    showAnalysisProgress() {
        this.analysisProgress.classList.remove('hidden');
        this.progressBar.style.width = '0%';
        this.analysisStatus.textContent = 'Initializing analysis...';
    }

    hideAnalysisProgress() {
        this.analysisProgress.classList.add('hidden');
    }

    updateProgress(percentage, status) {
        this.progressBar.style.width = percentage + '%';
        this.analysisStatus.textContent = status;
        
        // Update individual progress bars
        if (document.getElementById('facialAnalysis')) {
            document.getElementById('facialAnalysis').textContent = Math.round(percentage) + '%';
            document.getElementById('frequencyAnalysis').textContent = Math.round(percentage) + '%';
            document.getElementById('artifactAnalysis').textContent = Math.round(percentage) + '%';
            document.getElementById('neuralAnalysis').textContent = Math.round(percentage) + '%';
        }
    }

    hideResults() {
        this.results.classList.add('hidden');
    }

    updateSettings() {
        this.settings.sensitivity = this.sensitivityLevel.value;
        this.settings.analysisMode = this.analysisMode.value;
        this.settings.outputFormat = this.outputFormat.value;
        this.settings.autoDetect = this.autoDetect.checked;
        this.settings.realTime = this.realTime.checked;
        this.settings.saveHistory = this.saveHistory.checked;
        this.settings.autoReport = this.autoReport.checked;
    }

    updateThreshold() {
        this.settings.confidenceThreshold = parseInt(this.confidenceThreshold.value);
        this.thresholdValue.textContent = this.settings.confidenceThreshold + '%';
    }

    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    showNotification(message, type = 'info') {
        const notification = document.createElement('div');
        notification.className = `fixed top-4 right-4 p-4 rounded-lg shadow-lg z-50 max-w-sm ${
            type === 'error' ? 'bg-red-500' : type === 'success' ? 'bg-green-500' : 'bg-blue-500'
        } text-white`;
        notification.innerHTML = `
            <div class="flex items-center">
                <i class="fas ${type === 'error' ? 'fa-exclamation-circle' : type === 'success' ? 'fa-check-circle' : 'fa-info-circle'} mr-2"></i>
                <span>${message}</span>
            </div>
        `;

        document.body.appendChild(notification);
        setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 3000);
    }
}

// Initialize the backend detector when the page loads
document.addEventListener('DOMContentLoaded', () => {
    window.detector = new BackendAdvancedDetector();
});
