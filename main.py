import os
import json
import google.generativeai as genai
from flask import Flask, request, jsonify, session
from flask_sqlalchemy import SQLAlchemy
from flask_bcrypt import Bcrypt
from flask_cors import CORS
from datetime import datetime
import traceback

# -----------------------------------------------------------------------------
# НАЛАШТУВАННЯ ДОДАТКУ
# -----------------------------------------------------------------------------
app = Flask(__name__)


CORS(app, supports_credentials=True,
     origins=["посилання на фронт"])

# дані
app.config[
    'SQLALCHEMY_DATABASE_URI'] = 'посилання на базу'
GEMINI_API_KEY = "Токен геміні"
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['SECRET_KEY'] = 'super-secret-key-for-diploma-test-v2'
app.config['SESSION_COOKIE_HTTPONLY'] = True
app.config['SESSION_COOKIE_SAMESITE'] = 'None'
app.config['SESSION_COOKIE_SECURE'] = True

# Ініціалізація Gemini
genai.configure(api_key=GEMINI_API_KEY)

# Ініціалізація розширень
db = SQLAlchemy(app)
bcrypt = Bcrypt(app)

def get_current_user_id():
    """Отримує ID користувача із кастомного заголовка або відкочується до сесії"""
    user_id = request.headers.get('X-User-ID')
    if user_id and user_id.isdigit():
        return int(user_id)
    return session.get('user_id')


# ----------------------------------------------------------------------------
# МОДЕЛІ БАЗИ ДАНИХ
# -----------------------------------------------------------------------------
class User(db.Model):
    __tablename__ = 'user'
    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(128), nullable=False)
    points = db.Column(db.Integer, default=0)
    name = db.Column(db.String(100))
    correct_answers = db.Column(db.Integer, default=0)
    incorrect_answers = db.Column(db.Integer, default=0)


class Lesson(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    module_type = db.Column(db.String(50), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    content = db.Column(db.Text, nullable=False)


class Voucher(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    partner_name = db.Column(db.String(100), nullable=False)
    description = db.Column(db.String(255), nullable=False)
    cost = db.Column(db.Integer, nullable=False)
    image_url = db.Column(db.String(255))


class UserVoucher(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    voucher_id = db.Column(db.Integer, db.ForeignKey('voucher.id'), nullable=False)
    promo_code = db.Column(db.String(50), nullable=False)
    voucher = db.relationship('Voucher', backref='user_vouchers', lazy=True)


class News(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(255), nullable=False)
    content = db.Column(db.Text, nullable=False)
    image_url = db.Column(db.String(255))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class CustomModule(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    lessons = db.relationship('CustomLesson', backref='module', lazy=True, cascade="all, delete-orphan")


class CustomLesson(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    module_id = db.Column(db.Integer, db.ForeignKey('custom_module.id'), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    content = db.Column(db.Text, nullable=False)


# -----------------------------------------------------------------------------
# МАРШРУТИ АВТЕНТИФІКАЦІЇ
# -----------------------------------------------------------------------------

@app.route('/api/register', methods=['POST'])
def register():
    data = request.json
    email = data.get('email')
    password = data.get('password')
    name = data.get('name')
    if not email or not password or not name:
        return jsonify({"error": "Потрібні ім'я, пошта та пароль"}), 400
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "Ця пошта вже зареєстрована"}), 409
    hashed_password = bcrypt.generate_password_hash(password).decode('utf-8')
    new_user = User(email=email, name=name, password_hash=hashed_password)
    db.session.add(new_user)
    db.session.commit()
    session['user_id'] = new_user.id
    return jsonify({"message": "Користувач створений",
                    "user": {"id": new_user.id, "email": new_user.email, "name": new_user.name,
                             "points": new_user.points, "correct_answers": new_user.correct_answers,
                             "incorrect_answers": new_user.incorrect_answers}}), 201


@app.route('/api/login', methods=['POST'])
def login():
    data = request.json
    email = data.get('email')
    password = data.get('password')
    user = User.query.filter_by(email=email).first()
    if user and bcrypt.check_password_hash(user.password_hash, password):
        session['user_id'] = user.id
        return jsonify({"message": "Вхід успішний",
                        "user": {"id": user.id, "email": user.email, "name": user.name, "points": user.points,
                                 "correct_answers": user.correct_answers,
                                 "incorrect_answers": user.incorrect_answers}}), 200
    return jsonify({"error": "Неправильна пошта або пароль"}), 401


@app.route('/api/logout', methods=['POST'])
def logout():
    session.pop('user_id', None)
    return jsonify({"message": "Ви вийшли з системи"}), 200


@app.route('/api/profile', methods=['GET'])
def profile():
    user_id = get_current_user_id()  # ОНОВЛЕНО
    if not user_id:
        return jsonify({"error": "Не авторизований"}), 401
    user = User.query.get(user_id)
    if user:
        return jsonify(
            {"email": user.email, "name": user.name, "points": user.points, "correct_answers": user.correct_answers,
             "incorrect_answers": user.incorrect_answers}), 200
    return jsonify({"error": "Користувача не знайдено"}), 404


# -----------------------------------------------------------------------------
# МАРШРУТИ ДОДАТКУ
# -----------------------------------------------------------------------------

@app.route('/api/news', methods=['GET'])
def get_news():
    news_items = News.query.order_by(News.created_at.desc()).limit(5).all()
    return jsonify([{"id": item.id, "title": item.title, "content": item.content[:100] + "...",
                     "image_url": item.image_url, "created_at": item.created_at.strftime("%Y-%m-%d")} for item in
                    news_items]), 200


@app.route('/api/my-vouchers', methods=['GET'])
def get_my_vouchers():
    user_id = get_current_user_id()  # ОНОВЛЕНО
    if not user_id:
        return jsonify({"error": "Не авторизований"}), 401
    my_vouchers = UserVoucher.query.filter_by(user_id=user_id).all()
    return jsonify([{"promo_code": uv.promo_code, "partner_name": uv.voucher.partner_name,
                     "description": uv.voucher.description, "image_url": uv.voucher.image_url} for uv in
                    my_vouchers]), 200


@app.route('/api/lessons/<module_type>', methods=['GET'])
def get_lessons(module_type):
    lessons = Lesson.query.filter_by(module_type=module_type).all()
    return jsonify([{"id": l.id, "title": l.title} for l in lessons]), 200


@app.route('/api/lesson/<int:lesson_id>', methods=['GET'])
def get_lesson(lesson_id):
    lesson = Lesson.query.get(lesson_id)
    if lesson: return jsonify({"id": lesson.id, "title": lesson.title, "content": lesson.content}), 200
    return jsonify({"error": "Урок не знайдено"}), 404


@app.route('/api/vouchers', methods=['GET'])
def get_vouchers():
    vouchers = Voucher.query.all()
    return jsonify([{"id": v.id, "partner_name": v.partner_name, "description": v.description, "cost": v.cost,
                     "image_url": v.image_url} for v in vouchers]), 200


@app.route('/api/buy-voucher', methods=['POST'])
def buy_voucher():
    user_id = get_current_user_id()  # ОНОВЛЕНО
    if not user_id: return jsonify({"error": "Не авторизований"}), 401
    voucher_id = request.json.get('voucher_id')
    user = User.query.get(user_id)
    voucher = Voucher.query.get(voucher_id)
    if not voucher: return jsonify({"error": "Ваучер не знайдено"}), 404
    if user.points < voucher.cost: return jsonify({"error": "Недостатньо балів"}), 400
    user.points -= voucher.cost
    promo_code = f"PROMO_{voucher.partner_name.upper()}_{user.id}"
    new_user_voucher = UserVoucher(user_id=user.id, voucher_id=voucher.id, promo_code=promo_code)
    db.session.add(new_user_voucher)
    db.session.commit()
    return jsonify({"message": "Ваучер успішно придбано!", "promo_code": promo_code, "new_points": user.points}), 200


# -----------------------------------------------------------------------------
# ЛОГІКА GEMINI
# -----------------------------------------------------------------------------

def generate_quiz_from_text(text, module_type=""):
    try:
        model = genai.GenerativeModel('gemini-2.5-flash-lite')
    except Exception as e:
        print(f"КРИТИЧНА ПОМИЛКА: Не вдалося ініціалізувати модель 'gemini-2.5-flash-lite'.")
        print(traceback.format_exc())
        return None

    base_json_structure = """
    Поверни ВИНЯТКОВО JSON у форматі:
    { "questions": [ 
        { "type": "multiple_choice", "question_text": "Текст питання?", "options": ["Варіант 1", "Варіант 2"], "correct_answer": "Правильна відповідь" },
        { "type": "fill_in_blank", "question_text": "Текст питання?", "correct_answer": "Правильна відповідь" }
      ]
    }
    """
    if module_type == "random_language":
        prompt = f"Створи 10 випадкових питань для тестування знань з української мови. 7 'multiple_choice' і 3 'fill_in_blank'.\n{base_json_structure}"
    elif module_type == "random_history":
        prompt = f"Створи 10 випадкових питань для тестування знань з історії України. 7 'multiple_choice' і 3 'fill_in_blank'.\n{base_json_structure}"
    else:
        prompt = f"На основі цього тексту: {text}\nСтвори 10 питань (7 'multiple_choice', 3 'fill_in_blank').\n{base_json_structure}"

    try:
        response = model.generate_content(prompt)
        if not response.text:
            print(f"ПОМИЛКА: Gemini повернув порожню відповідь. Деталі: {response.prompt_feedback}")
            return None
        json_text = response.text.strip().replace("```json", "").replace("```", "")
        quiz_data = json.loads(json_text)

        normalized_questions = []
        for i, q in enumerate(quiz_data.get('questions', [])):
            question_text = q.get('question_text') or q.get('text') or q.get('question')
            correct_answer = q.get('correct_answer') or q.get('answer')
            if not question_text:
                continue
            if not correct_answer:
                continue

            q['question_text'] = question_text
            q['correct_answer'] = correct_answer
            normalized_questions.append(q)

        if not normalized_questions:
            print("ПОМИЛКА: Жодне питання не пройшло нормалізацію.")
            return None

        
        quiz_data['questions'] = normalized_questions
        return quiz_data
    except json.JSONDecodeError as e:
        print(f"ПОМИЛКА JSON: Gemini відповів НЕ-JSON текстом. Помилка: {e}")
        return None
    except Exception as e:
        print(f"Помилка генерації Gemini: {e}")
        return None


# -----------------------------------------------------------------------------
# МАРШРУТИ КВІЗІВ
# -----------------------------------------------------------------------------

@app.route('/api/generate-quiz/<int:lesson_id>', methods=['GET'])
def get_quiz(lesson_id):
    lesson = Lesson.query.get(lesson_id)
    if not lesson:
        return jsonify({"error": "Урок не знайдено"}), 404
    quiz_data = generate_quiz_from_text(lesson.content)
    if quiz_data:
        return jsonify(quiz_data), 200
    return jsonify({"error": "Не вдалося згенерувати квіз. Можливо, проблеми з API Gemini."}), 500


@app.route('/api/generate-random-quiz/<module_type>', methods=['GET'])
def get_random_quiz(module_type):
    if module_type not in ['language', 'history']:
        return jsonify({"error": "Невірний тип модуля"}), 400
    quiz_data = generate_quiz_from_text("", module_type=f"random_{module_type}")
    if quiz_data:
        return jsonify(quiz_data), 200
    return jsonify({"error": "Не вдалося згенерувати квіз. Можливо, проблеми з API Gemini."}), 500


@app.route('/api/submit-quiz', methods=['POST'])
def submit_quiz():
    user_id = get_current_user_id()  
    if not user_id:
        return jsonify({"error": "Не авторизований"}), 401

    user_answers = request.json.get('answers', {})
    correct_count = 0
    incorrect_count = 0

    
    for key, data in user_answers.items():
        if isinstance(data, dict):
            user_val = str(data.get('user_answer', '')).strip().lower()
            correct_val = str(data.get('correct_answer', '')).strip().lower()

            if user_val and user_val == correct_val:
                correct_count += 1
            else:
                incorrect_count += 1

    POINTS_PER_CORRECT = 2
    POINTS_PER_INCORRECT = 1
    points_earned = (correct_count * POINTS_PER_CORRECT) - (incorrect_count * POINTS_PER_INCORRECT)

    user = User.query.get(user_id)
    if not user:
        return jsonify({"error": "Користувача не знайдено"}), 404

    user.points += points_earned
    user.correct_answers += correct_count
    user.incorrect_answers += incorrect_count
    db.session.commit()

    return jsonify({
        "message": "Квіз пройдено!",
        "correct_count": correct_count,
        "incorrect_count": incorrect_count,
        "points_earned": points_earned,
        "new_total_points": user.points
    }), 200


# -----------------------------------------------------------------------------
# ФУНКЦІЯ СТВОРЕННЯ ТАБЛИЦЬ ТА ПОЧАТКОВИХ ДАНИХ
# -----------------------------------------------------------------------------

def create_initial_data():
    with app.app_context():
        db.create_all()
        if Lesson.query.count() == 0:
            print("Створення початкових уроків...")
            db.session.add_all([
                Lesson(module_type='language', title='Урок 1: Спрощення', content='Текст уроку про спрощення...'),
                Lesson(module_type='language', title='Урок 2: Милозвучність',
                       content='Текст уроку про чергування У-В...'),
                Lesson(module_type='history', title='Урок 1: Київська Русь',
                       content='Текст уроку про Київську Русь...'),
                Lesson(module_type='history', title='Урок 2: Козацька доба', content='Текст уроку про Козаччину...')
            ])
            db.session.commit()
        if Voucher.query.count() == 0:
            print("Створення початкових ваучерів (з новими URL)...")
            db.session.add_all([
                Voucher(partner_name='Yakaboo', description='Знижка 10%', cost=100,
                        image_url='https://placehold.co/100x100/7E40F6/FFFFFF?text=Yakaboo'),
                Voucher(partner_name='Наш Формат', description='Знижка 15%', cost=150,
                        image_url='https://placehold.co/100x100/4169E1/FFFFFF?text=NF'),
                Voucher(partner_name='Кав\'ярня', description='Безкоштовна кава', cost=200,
                        image_url='https://placehold.co/100x100/FFA500/FFFFFF?text=Кава')
            ])
            db.session.commit()
        if News.query.count() == 0:
            print("Створення початкових новин...")
            db.session.add_all([
                News(title='Вітаємо у нашому додатку!',
                     content='Ми запустили нову освітню платформу. Навчайтесь, збирайте бали та отримуйте призи! Попереду багато цікавого.',
                     image_url='https://placehold.co/300x150/8A2BE2/FFFFFF?text=Welcome!'),
                News(title='Новий модуль: Історія України',
                     content='Ми додали 10 нових уроків з історії. Перевірте свої знання та дізнайтесь щось нове про минуле нашої країни.',
                     image_url='https://placehold.co/300x150/4169E1/FFFFFF?text=Історія')
            ])
            db.session.commit()
        print("База даних готова.")


# -----------------------------------------------------------------------------
# МАРШРУТИ ДЛЯ ВЛАСНИХ ВИВЧЕНЬ
# -----------------------------------------------------------------------------

@app.route('/api/generate-custom-module', methods=['POST'])
def generate_custom_module():
    user_id = get_current_user_id()  # ОНОВЛЕНО
    if not user_id:
        return jsonify({"error": "Не авторизований"}), 401
    data = request.json
    topic = data.get('topic')
    chapters_count = int(data.get('chapters_count', 3))
    if not topic:
        return jsonify({"error": "Вкажіть тему"}), 400
    model = genai.GenerativeModel('gemini-2.0-flash')
    plan_prompt = f"""
    Створи список із {chapters_count} назв розділів для навчального курсу на тему: "{topic}".
    Поверни ВИНЯТКОВО JSON масив рядків. 
    Приклад: ["Вступ до теми", "Основні поняття", "Висновки"]
    """
    try:
        plan_response = model.generate_content(plan_prompt)
        plan_text = plan_response.text.strip().replace("```json", "").replace("```", "")
        titles = json.loads(plan_text)
        new_module = CustomModule(user_id=user_id, title=topic)
        db.session.add(new_module)
        db.session.flush()
        for title in titles:
            content_prompt = f"""
            Напиши короткий, пізнавальний навчальний урок (близько 150-200 слів) 
            для розділу "{title}" в рамках курсу "{topic}".
            Пиши українською мовою, структуровано. Використовуй HTML теги <p>, <ul>, <li>, <strong> для форматування.
            """
            content_response = model.generate_content(content_prompt)
            content_text = content_response.text.replace("```html", "").replace("```", "")
            new_lesson = CustomLesson(module_id=new_module.id, title=title, content=content_text)
            db.session.add(new_lesson)
        db.session.commit()
        return jsonify({"message": "Курс створено успішно", "module_id": new_module.id}), 201
    except Exception as e:
        print(traceback.format_exc())
        return jsonify({"error": f"Помилка генерації: {str(e)}"}), 500


@app.route('/api/my-custom-modules', methods=['GET'])
def get_my_custom_modules():
    user_id = get_current_user_id()  # ОНОВЛЕНО
    if not user_id:
        return jsonify({"error": "Не авторизований"}), 401
    modules = CustomModule.query.filter_by(user_id=user_id).order_by(CustomModule.created_at.desc()).all()
    result = []
    for mod in modules:
        result.append({
            "id": mod.id,
            "title": mod.title,
            "lessons_count": len(mod.lessons)
        })
    return jsonify(result), 200


@app.route('/api/custom-module-details/<int:module_id>', methods=['GET'])
def get_custom_module_details(module_id):
    module = CustomModule.query.get(module_id)
    if not module:
        return jsonify({"error": "Модуль не знайдено"}), 404

    lessons = [{"id": l.id, "title": l.title} for l in module.lessons]
    return jsonify({"id": module.id, "title": module.title, "lessons": lessons}), 200


@app.route('/api/generate-custom-quiz/<int:module_id>', methods=['GET'])
def generate_custom_quiz(module_id):
    module = CustomModule.query.get(module_id)
    if not module:
        return jsonify({"error": "Модуль не знайдено"}), 404
    full_text = f"Тема курсу: {module.title}. "
    for lesson in module.lessons:
        full_text += f" Розділ {lesson.title}: {lesson.content} "
    quiz_data = generate_quiz_from_text(full_text[:10000])
    if quiz_data:
        return jsonify(quiz_data), 200
    return jsonify({"error": "Не вдалося згенерувати квіз."}), 500

@app.route('/api/custom-lesson/<int:lesson_id>', methods=['GET'])
def get_custom_lesson(lesson_id):
    lesson = CustomLesson.query.get(lesson_id)
    if lesson:
        return jsonify({"id": lesson.id, "title": lesson.title, "content": lesson.content}), 200
    return jsonify({"error": "Кастомний урок не знайдено"}), 404


if __name__ == '__main__':
    create_initial_data()
    port = int(os.environ.get('PORT', 5000))
    app.run(debug=True, host='0.0.0.0', port=port)
