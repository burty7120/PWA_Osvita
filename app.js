(function() {
    "use strict";

    // 1. НАЛАШТУВАННЯ
    const API_URL = "https://flaskpwa123-production-c172.up.railway.app/api";

    const appContainer = document.getElementById('app-container');
    const navButtons = document.querySelectorAll('.nav-button');
    
    let state = {
        currentUser: null, // { name, email, points, correct_answers, incorrect_answers }
        currentQuiz: [],
        currentAnswers: {} 
    };

    // 2. PWA ЛОГІКА
    window.addEventListener('load', () => {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('service-worker.js')
                .then(registration => console.log('Service Worker зареєстровано:', registration))
                .catch(error => console.log('Помилка реєстрації Service Worker:', error));
        }
        
        checkLoginStatus();
        window.addEventListener('hashchange', router);
        router();
    });

    function router() {
        const hash = window.location.hash || '#home';
        
        navButtons.forEach(btn => {
            btn.classList.toggle('active', btn.href && btn.href.endsWith(hash));
        });

        if (!hash.startsWith('#quiz') && !hash.startsWith('#results')) {
            state.currentQuiz = [];
            state.currentAnswers = {};
        }

        switch (true) {
            case hash === '#home':
                renderHomePage();
                break;
            case hash === '#vouchers':
                renderVouchersPage();
                break;
            case hash === '#profile':
                renderProfilePage();
                break;
            case hash.startsWith('#module/'):
                renderModuleListPage(hash.split('/')[1]);
                break;
            // --- НОВІ РОУТИ ---
            case hash === '#custom-modules':
                renderCustomModulesPage();
                break;
            case hash.startsWith('#custom-topic/'): // Перегляд уроків конкретної теми
                renderCustomTopicPage(hash.split('/')[1]);
                break;
            // ------------------
            case hash.startsWith('#lesson/'):
                renderLessonPage(hash.split('/')[1]);
                break;
            case hash.startsWith('#quiz/'):
                renderQuizPage(hash.split('/')[1]);
                break;
            case hash.startsWith('#random-quiz/'):
                renderQuizPage(null, hash.split('/')[1]); // Це для стандартних
                break;
            // --- НОВИЙ РОУТ ДЛЯ КВІЗУ ПО ВЛАСНІЙ ТЕМІ ---
            case hash.startsWith('#custom-quiz-all/'):
                // Передаємо null як lessonId, але третім параметром ID кастомної теми
                renderQuizPage(null, null, hash.split('/')[1]); 
                break;
            // ---------------------------------------------
            case hash.startsWith('#results'):
                renderQuizResultsPage();
                break;
            default:
                renderHomePage();
                break;
        }
    }

    function renderPage(templateId) {
        const template = document.getElementById(templateId);
        if (!template) {
            console.error('Шаблон не знайдено:', templateId);
            return null;
        }
        appContainer.innerHTML = ''; 
        const clone = template.content.cloneNode(true);
        appContainer.appendChild(clone);
        return appContainer;
    }

    function showLoading() {
        renderPage('template-loading');
    }

    // 4. РЕНДЕРІНГ СТОРІНОК (ОНОВЛЕНО renderQuizPage)

    async function renderHomePage() {
        const page = renderPage('template-home');
        if (!page) return;

        page.querySelector('.card[data-module="language"]').addEventListener('click', () => window.location.hash = '#module/language');
        page.querySelector('.card[data-module="history"]').addEventListener('click', () => window.location.hash = '#module/history');
        page.querySelector('.card[data-module="custom"]').addEventListener('click', () => window.location.hash = '#custom-modules');
        
        // Завантажуємо новини
        const newsContainer = page.querySelector('#news-feed-container');
        newsContainer.innerHTML = '<div class="loading-spinner"></div>';
        try {
            const newsItems = await apiFetch('/news');
            newsContainer.innerHTML = '';
            if (newsItems.length === 0) {
                newsContainer.innerHTML = '<p>Новин поки немає.</p>';
                return;
            }
            newsItems.forEach(item => {
                const newsEl = document.createElement('div');
                newsEl.className = 'news-item';
                newsEl.innerHTML = `
                    <img src="${item.image_url}" alt="${item.title}">
                    <div class="news-item-content">
                        <h3>${item.title}</h3>
                        <p>${item.content}</p>
                    </div>
                `;
                newsContainer.appendChild(newsEl);
            });
        } catch (error) {
            newsContainer.innerHTML = `<p class="error-message">Не вдалося завантажити новини.</p>`;
        }
    }

    async function renderModuleListPage(moduleType) {
        state.currentModule = moduleType;
        showLoading();
        const page = renderPage('template-module-list');
        if (!page) return;

        page.querySelector('#module-title').textContent = moduleType === 'language' ? 'Вчимо Українську' : 'Вчимо Історію';
        page.querySelector('#random-quiz-btn').addEventListener('click', () => window.location.hash = `#random-quiz/${moduleType}`);

        const listContainer = page.querySelector('#lesson-list-container');
        try {
            const lessons = await apiFetch(`/lessons/${moduleType}`);
            listContainer.innerHTML = ''; 
            lessons.forEach(lesson => {
                const lessonEl = document.createElement('div');
                lessonEl.className = 'card'; // Використовуємо .card
                lessonEl.textContent = lesson.title;
                lessonEl.dataset.id = lesson.id;
                lessonEl.style.cursor = 'pointer';
                lessonEl.addEventListener('click', () => window.location.hash = `#lesson/${lesson.id}`);
                listContainer.appendChild(lessonEl);
            });
        } catch (error) {
            listContainer.innerHTML = `<p class="error-message">Не вдалося завантажити уроки: ${error.message}</p>`;
        }
    }

    async function renderLessonPage(lessonId) {
        showLoading();
        const page = renderPage('template-lesson');
        if (!page) return;

        try {
            const lesson = await apiFetch(`/lesson/${lessonId}`);
            page.querySelector('#lesson-title').textContent = lesson.title;
            page.querySelector('#lesson-content-text').innerHTML = lesson.content.replace(/\n/g, '<br>'); 
            page.querySelector('#start-quiz-btn').addEventListener('click', () => {
                if (!state.currentUser) {
                    alert("Будь ласка, увійдіть, щоб проходити тестування.");
                    window.location.hash = '#profile';
                    return;
                }
                window.location.hash = `#quiz/${lessonId}`;
            });
        } catch (error) {
            page.innerHTML = `<h1 class="page-title">Помилка</h1><p class="error-message">${error.message}</p>`;
        }
    }

    // -------------------------------------------------
    // ФУНКЦІЯ ОНОВЛЕНА (Підтримує власні теми)
    // -------------------------------------------------
    async function renderQuizPage(lessonId, moduleType = null, customModuleId = null) {
        if (!state.currentUser) {
            alert("Будь ласка, увійдіть.");
            window.location.hash = '#profile';
            return;
        }
        
        const page = renderPage('template-quiz');
        if (!page) return;
        
        const quizContainer = page.querySelector('#quiz-container');
        const submitBtn = page.querySelector('#submit-quiz-btn');
        const titleEl = page.querySelector('.page-title');

        // Встановлюємо заголовок залежно від типу квізу
        if (customModuleId) {
            titleEl.textContent = "Екзамен по темі";
        } else if (moduleType) {
             titleEl.textContent = moduleType === 'language' ? "Тест: Мова" : "Тест: Історія";
        } else {
             titleEl.textContent = "Тестування по уроку";
        }
        
        // Показуємо спіннер
        quizContainer.innerHTML = '<div class="loading-spinner" style="margin-top: 50px;"></div>';
        submitBtn.style.display = 'none';

        try {
            let endpoint;
            
            // Визначаємо, який API викликати
            if (lessonId) {
                // 1. Квіз по конкретному уроку (працює для всіх уроків, якщо ID унікальні)
                endpoint = `/generate-quiz/${lessonId}`;
            } else if (customModuleId) {
                // 2. НОВЕ: Рандомний квіз по всій власній темі
                endpoint = `/generate-custom-quiz/${customModuleId}`;
            } else {
                // 3. Рандомний квіз по стандартній темі (історія/мова)
                endpoint = `/generate-random-quiz/${moduleType}`;
            }

            const quizData = await apiFetch(endpoint);

            state.currentQuiz = quizData.questions;
            state.currentAnswers = {};
            
            // Очищуємо спіннер
            quizContainer.innerHTML = ''; 

            if (!state.currentQuiz || state.currentQuiz.length === 0) {
                 throw new Error("Отримано порожній список питань.");
            }

            // Рендеримо питання
            state.currentQuiz.forEach((q, index) => {
                const questionEl = document.createElement('div');
                questionEl.className = 'quiz-question';
                let optionsHTML = '';

                if (q.type === 'multiple_choice') {
                    optionsHTML = '<div class="quiz-options">';
                    if (q.options && Array.isArray(q.options)) {
                        q.options.forEach(option => {
                            // Екранування лапок для value
                            const safeOption = option.replace(/"/g, '&quot;');
                            optionsHTML += `<label class="option"><input type="radio" name="q${index}" value="${safeOption}"> ${option}</label>`;
                        });
                    }
                    optionsHTML += '</div>';
                } else if (q.type === 'fill_in_blank') {
                    optionsHTML = `<input type="text" name="q${index}" placeholder="Введіть відповідь">`;
                }

                questionEl.innerHTML = `<p><strong>${index + 1}.</strong> ${q.question_text}</p>${optionsHTML}`;
                quizContainer.appendChild(questionEl);
            });
            
            // Показуємо кнопку завершення
            submitBtn.style.display = 'block';
            
            // Слухач змін відповідей
            quizContainer.addEventListener('change', (e) => {
                const target = e.target;
                const questionIndex = target.name.replace('q', '');
                state.currentAnswers[questionIndex] = target.value;
                
                // Підсвітка вибраного варіанту
                if (target.type === 'radio') {
                    const parentLabel = target.closest('.option');
                    if (parentLabel) {
                        const allOptions = parentLabel.closest('.quiz-options').querySelectorAll('.option');
                        allOptions.forEach(opt => opt.classList.remove('selected'));
                        parentLabel.classList.add('selected');
                    }
                }
            });
            
            // Видаляємо старі слухачі (cloneNode hack для очистки event listeners)
            const newBtn = submitBtn.cloneNode(true);
            submitBtn.parentNode.replaceChild(newBtn, submitBtn);
            
            newBtn.addEventListener('click', submitQuiz);

        } catch (error) {
            quizContainer.innerHTML = `<p class="error-message">Не вдалося згенерувати квіз. <br>Деталі: ${error.message}</p>`;
        }
    }
    
    function renderQuizResultsPage() {
        const page = renderPage('template-quiz-results');
        if (!page) return;
        
        const results = state.lastQuizResult;
        if (!results) {
            window.location.hash = '#home'; // Немає результатів, йдемо додому
            return;
        }
        
        page.querySelector('#results-correct').textContent = results.correct_count;
        page.querySelector('#results-incorrect').textContent = results.incorrect_count;
        page.querySelector('#results-points').textContent = results.points_earned;
        page.querySelector('#results-total').textContent = results.new_total_points;
        
        page.querySelector('#back-to-home-btn').addEventListener('click', () => window.location.hash = '#home');
        
        // Очищуємо результати
        delete state.lastQuizResult;
    }


    async function renderProfilePage() {
        const page = renderPage('template-profile');
        if (!page) return;

        // Логіка перемикання форм
        const loginForm = page.querySelector('#login-form');
        const registerForm = page.querySelector('#register-form');
        const errorEl = page.querySelector('#auth-error');

        page.querySelector('#show-register').addEventListener('click', (e) => {
            e.preventDefault();
            loginForm.style.display = 'none';
            registerForm.style.display = 'block';
            errorEl.style.display = 'none';
        });
        page.querySelector('#show-login').addEventListener('click', (e) => {
            e.preventDefault();
            loginForm.style.display = 'block';
            registerForm.style.display = 'none';
            errorEl.style.display = 'none';
        });

        // Обробники кнопок
        page.querySelector('#register-btn').addEventListener('click', handleRegister);
        page.querySelector('#login-btn').addEventListener('click', handleLogin);
        page.querySelector('#logout-btn').addEventListener('click', handleLogout);

        updateProfileUI(); // Оновлюємо UI (показуємо форму або профіль)
        
        // Якщо юзер залогінений, завантажуємо його ваучери
        if (state.currentUser) {
            loadMyVouchers();
        }
    }

    async function renderVouchersPage() {
        showLoading();
        const page = renderPage('template-vouchers');
        if (!page) return;
        const msgEl = page.querySelector('#voucher-message');
        const listContainer = page.querySelector('#voucher-list-container');
        
        try {
            const vouchers = await apiFetch('/vouchers');
            listContainer.innerHTML = '';
            vouchers.forEach(v => {
                const voucherEl = document.createElement('div');
                voucherEl.className = 'card voucher-item'; // Використовуємо .card
                voucherEl.innerHTML = `
                    <img src="${v.image_url}" alt="${v.partner_name}">
                    <div class="voucher-info">
                        <h3>${v.partner_name}</h3>
                        <p>${v.description}</p>
                    </div>
                    <div>
                        <p class="voucher-cost">${v.cost} балів</p>
                        <button class="buy-voucher-btn" data-id="${v.id}" ${state.currentUser ? '' : 'disabled'}>
                            Купити
                        </button>
                    </div>
                `;
                listContainer.appendChild(voucherEl);
            });
            
            listContainer.addEventListener('click', (e) => {
                if (e.target.classList.contains('buy-voucher-btn')) {
                    buyVoucher(e.target.dataset.id, e.target, msgEl);
                }
            });

        } catch (error) {
            listContainer.innerHTML = `<p class="error-message">Не вдалося завантажити ваучери: ${error.message}</p>`;
        }
    }

    // --- НОВІ ФУНКЦІЇ ДЛЯ CUSTOM MODULES ---

    async function renderCustomModulesPage() {
        if (!state.currentUser) {
            alert("Будь ласка, увійдіть, щоб створювати власні теми.");
            window.location.hash = '#profile';
            return;
        }

        const page = renderPage('template-custom-modules');
        const listContainer = page.querySelector('#custom-modules-list');
        const modal = page.querySelector('#create-modal');
        const topicNameInput = page.querySelector('#new-topic-name');
        const chapterCountInput = page.querySelector('#new-topic-chapters');

        // Логіка Модального вікна
        page.querySelector('#create-topic-btn').addEventListener('click', () => {
            modal.classList.add('active');
        });

        page.querySelector('#modal-cancel').addEventListener('click', () => {
            modal.classList.remove('active');
        });

        // Логіка Створення Теми
        page.querySelector('#modal-submit').addEventListener('click', async () => {
            const topic = topicNameInput.value.trim();
            const chapters = chapterCountInput.value;

            if (!topic) {
                alert("Введіть назву теми");
                return;
            }

            modal.classList.remove('active');
            listContainer.innerHTML = `
                <div class="loading-spinner"></div>
                <p style="text-align:center; margin-top:10px;">Генеруємо ваш курс за допомогою AI...<br>Це може зайняти хвилину.</p>
            `;

            try {
                // Викликаємо API для генерації
                await apiFetch('/generate-custom-module', 'POST', { 
                    topic: topic, 
                    chapters_count: chapters 
                });
                
                // Перезавантажуємо список після успіху
                renderCustomModulesPage(); 
            } catch (error) {
                alert("Помилка генерації: " + error.message);
                renderCustomModulesPage(); // Повертаємось назад
            }
        });

        // Завантаження списку існуючих тем
        try {
            listContainer.innerHTML = '<div class="loading-spinner"></div>';
            const modules = await apiFetch('/my-custom-modules'); // Цей endpoint має повернути список тем юзера
            
            listContainer.innerHTML = '';
            if (modules.length === 0) {
                listContainer.innerHTML = '<p style="text-align:center; color: var(--text-color-light);">У вас поки немає власних тем.</p>';
            }

            modules.forEach(mod => {
                const el = document.createElement('div');
                el.className = 'card';
                el.innerHTML = `<h3>${mod.title}</h3><p>${mod.lessons_count} уроків</p>`;
                el.style.cursor = 'pointer';
                el.addEventListener('click', () => window.location.hash = `#custom-topic/${mod.id}`);
                listContainer.appendChild(el);
            });

        } catch (error) {
            listContainer.innerHTML = `<p class="error-message">Не вдалося завантажити теми.</p>`;
        }
    }

    async function renderCustomTopicPage(moduleId) {
        showLoading();
        const page = renderPage('template-custom-lessons');
        if (!page) return;

        const listContainer = page.querySelector('#custom-lesson-list');
        const titleEl = page.querySelector('#custom-module-title');
        
        // Кнопка загального квізу
        page.querySelector('#custom-random-quiz-btn').addEventListener('click', () => {
            window.location.hash = `#custom-quiz-all/${moduleId}`;
        });

        try {
            // Отримуємо уроки конкретної теми
            const data = await apiFetch(`/custom-module-details/${moduleId}`);
            titleEl.textContent = data.title; // Назва теми

            listContainer.innerHTML = '';
            data.lessons.forEach(lesson => {
                const lessonEl = document.createElement('div');
                lessonEl.className = 'card';
                lessonEl.textContent = lesson.title;
                lessonEl.style.cursor = 'pointer';
                // Використовуємо той самий роут #lesson, припускаючи що ID унікальні
                lessonEl.addEventListener('click', () => window.location.hash = `#lesson/${lesson.id}`);
                listContainer.appendChild(lessonEl);
            });

        } catch (error) {
            listContainer.innerHTML = `<p class="error-message">Помилка: ${error.message}</p>`;
        }
    }

    // 5. ЛОГІКА АВТЕНТИФІКАЦІЇ
    
    async function checkLoginStatus() {
        try {
            const data = await apiFetch('/profile');
            state.currentUser = data;
            // Зберігаємо свіжі дані профілю для офлайну
            localStorage.setItem('cached_user', JSON.stringify(data));
        } catch (error) {
            // Якщо сталася помилка (наприклад, немає інтернету), шукаємо дані в кеші
            const cachedUser = localStorage.getItem('cached_user');
            if (cachedUser && localStorage.getItem('user_id')) {
                state.currentUser = JSON.parse(cachedUser);
                console.log("Завантажено офлайн-профіль");
            } else {
                state.currentUser = null;
            }
        }
        
        // Оновлюємо UI, якщо ми на сторінці профілю
        if (window.location.hash === '#profile') {
            updateProfileUI();
        }
    }

    function updateProfileUI() {
        const authForms = document.getElementById('auth-forms');
        const userInfo = document.getElementById('user-info');
        
        if (authForms && userInfo) {
            if (state.currentUser) {
                authForms.style.display = 'none';
                userInfo.style.display = 'block';
                document.getElementById('user-name').textContent = state.currentUser.name;
                document.getElementById('user-email').textContent = state.currentUser.email;
                document.getElementById('user-avatar').textContent = state.currentUser.name[0].toUpperCase();
                document.getElementById('user-points').textContent = state.currentUser.points;
                document.getElementById('user-correct').textContent = state.currentUser.correct_answers;
                document.getElementById('user-incorrect').textContent = state.currentUser.incorrect_answers;
            } else {
                authForms.style.display = 'block';
                userInfo.style.display = 'none';
            }
        }
    }

    async function handleRegister(e) {
        e.preventDefault();
        const name = document.getElementById('register-name').value;
        const email = document.getElementById('register-email').value;
        const password = document.getElementById('register-password').value;
        const errorEl = document.getElementById('auth-error');

        try {
            const data = await apiFetch('/register', 'POST', { name, email, password });
            state.currentUser = data.user;
            localStorage.setItem('user_id', data.user.id);
            localStorage.setItem('cached_user', JSON.stringify(data.user));
            updateProfileUI();
            loadMyVouchers(); 
        } catch (error) {
            errorEl.textContent = error.message;
            errorEl.style.display = 'block';
        }
    }

    async function handleLogin(e) {
        e.preventDefault();
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;
        const errorEl = document.getElementById('auth-error');

        try {
            const data = await apiFetch('/login', 'POST', { email, password });
            state.currentUser = data.user;
            localStorage.setItem('user_id', data.user.id);
            localStorage.setItem('cached_user', JSON.stringify(data.user));
            updateProfileUI();
            loadMyVouchers(); 
        } catch (error) {
            errorEl.textContent = error.message;
            errorEl.style.display = 'block';
        }
    }

    async function handleLogout() {
        try {
            await apiFetch('/logout', 'POST');
            state.currentUser = null;
            localStorage.removeItem('user_id'); 
            localStorage.removeItem('cached_user');
            updateProfileUI();
        } catch (error) {
            alert('Помилка виходу: ' + error.message);
        }
    }

    // 6. ЛОГІКА КВІЗІВ ТА ВАУЧЕРІВ

    async function submitQuiz() {
        try {
            // <--- ДОДАНО: Формуємо об'єкт з відповідями юзера ТА правильними відповідями
            const answersPayload = {};
            state.currentQuiz.forEach((q, index) => {
                answersPayload[index] = {
                    user_answer: state.currentAnswers[index] || "",
                    correct_answer: q.correct_answer
                };
            });

            const result = await apiFetch('/submit-quiz', 'POST', {
                answers: answersPayload // <--- ЗМІНЕНО: відправляємо новий формат
            });
            
            // Оновлюємо бали локально
            if (state.currentUser) {
                state.currentUser.points = result.new_total_points;
                state.currentUser.correct_answers += result.correct_count;
                state.currentUser.incorrect_answers += result.incorrect_count;
            }
            
            // Зберігаємо результат для сторінки #results
            state.lastQuizResult = result;
            window.location.hash = '#results';
            
        } catch (error) {
            alert('Помилка відправки квізу: ' + error.message);
        }
    }
    
    async function buyVoucher(voucherId, button, msgEl) {
        button.disabled = true;
        button.textContent = 'Обробка...';
        
        try {
            const result = await apiFetch('/buy-voucher', 'POST', { voucher_id: voucherId });
            
            state.currentUser.points = result.new_points;
            msgEl.textContent = `Вітаємо! Ваш промокод: ${result.promo_code}`;
            msgEl.style.display = 'block';
            
            if (document.getElementById('user-points')) {
                document.getElementById('user-points').textContent = result.new_points;
            }
            
            button.textContent = 'Куплено';
        } catch (error) {
            alert('Не вдалося купити ваучер: ' + error.message);
            button.disabled = false;
            button.textContent = 'Купити';
        }
    }
    
    async function loadMyVouchers() {
        const container = document.getElementById('my-vouchers-container');
        if (!container) return; // Не на сторінці профілю
        
        container.innerHTML = '<div class="loading-spinner"></div>';
        try {
            const myVouchers = await apiFetch('/my-vouchers');
            container.innerHTML = '';
            if (myVouchers.length === 0) {
                container.innerHTML = '<p>У вас поки немає куплених ваучерів.</p>';
                return;
            }
            myVouchers.forEach(v => {
                const voucherEl = document.createElement('div');
                voucherEl.className = 'card voucher-item my-voucher-list'; // Стилізуємо як картку
                voucherEl.innerHTML = `
                    <img src="${v.image_url}" alt="${v.partner_name}">
                    <div class="voucher-info">
                        <h3>${v.partner_name}</h3>
                        <p>${v.description}</p>
                        <span class="promo-code">${v.promo_code}</span>
                    </div>
                `;
                container.appendChild(voucherEl);
            });
        } catch (error) {
            container.innerHTML = `<p class="error-message">Не вдалося завантажити ваші ваучери.</p>`;
        }
    }

    // 7. УТИЛІТА API FETCH
    async function apiFetch(endpoint, method = 'GET', body = null) {
        const url = `${API_URL}${endpoint}`;
        const options = {
            method: method,
            headers: { 
                'Content-Type': 'application/json',
                'X-User-ID': localStorage.getItem('user_id') || '' 
            },
            credentials: 'include' 
        };
        
        if (body) {
            options.body = JSON.stringify(body);
        }
        
        try {
            // Спроба зробити реальний запит до сервера
            const response = await fetch(url, options);
            const data = await response.json(); 
            
            if (!response.ok) {
                throw new Error(data.error || `Помилка ${response.status}`);
            }
            
            // НОВЕ: Якщо це GET-запит (отримання новин, уроків тощо) і він успішний, 
            // зберігаємо результат у localStorage як резервну копію!
            if (method === 'GET') {
                localStorage.setItem(`offline_cache_${endpoint}`, JSON.stringify(data));
            }
            
            return data;
            
        } catch (error) {
            // НОВЕ: Якщо немає інтернету (fetch впав), шукаємо дані в нашій "заначці"
            if (method === 'GET') {
                const cachedData = localStorage.getItem(`offline_cache_${endpoint}`);
                if (cachedData) {
                    console.log(`[ОФЛАЙН] Віддаємо збережені дані для: ${endpoint}`);
                    return JSON.parse(cachedData); // Повертаємо кеш так, ніби це відповідь сервера
                }
            }
            
            console.error(`Помилка API (${endpoint}):`, error);
            // Виводимо більш зрозумілу помилку, якщо і інтернету немає, і кеш порожній
            throw new Error('Немає з\'єднання з сервером. Перевірте інтернет.'); 
        }
    }
})();

