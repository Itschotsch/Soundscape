from flask import Flask, render_template, jsonify, request
import os
import json

app = Flask(__name__)

# Load config.json at startup
CONFIG_PATH = os.path.join(os.path.dirname(__file__), "config.json")
with open(CONFIG_PATH, "r") as f:
    CONFIG = json.load(f)


@app.route("/")
def index():
    return render_template("index.jinja")


@app.route("/config.json")
def config():
    return jsonify(CONFIG)

@app.route("/save-config", methods=["POST"])
def save_config():
    global CONFIG
    new_config_data = request.get_json()

    # Basic validation
    if not new_config_data or "zones" not in new_config_data:
        return jsonify({"status": "error", "message": "Invalid data"}), 400

    CONFIG = new_config_data
    with open(CONFIG_PATH, "w") as f:
        json.dump(CONFIG, f, indent=4)

    return jsonify({"status": "success", "message": "Configuration saved."})

if __name__ == "__main__":
    app.run(debug=True)
