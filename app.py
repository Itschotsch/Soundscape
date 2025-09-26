from flask import Flask, render_template, send_from_directory, jsonify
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


if __name__ == "__main__":
    app.run(debug=True)
