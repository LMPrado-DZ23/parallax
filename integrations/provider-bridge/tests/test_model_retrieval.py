"""Local HTTP contract for retrieving a configured model."""
import pytest

from ai_bridge import proxy, proxy_auth


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(proxy, '_LOCAL_AUTH_TOKEN', '')
    monkeypatch.setattr(proxy.cfg, 'get_providers', lambda: [{
        'name': 'Local', 'api_key': 'private-fixture',
        'models': [{'id': 'org/model', 'label': 'Example'}],
    }])
    token = proxy_auth.create('catalog', scopes=['models:read'])['secret']
    return proxy.app.test_client(), {'Authorization': f'Bearer {token}'}


def test_retrieve_matches_list_without_disclosing_credentials(client):
    http, headers = client
    listing = http.get('/v1/models', headers=headers)
    response = http.get('/v1/models/Local/org/model', headers=headers)
    assert listing.status_code == response.status_code == 200
    assert response.json == listing.json['data'][0]
    assert response.json['id'] == 'Local/org/model'
    assert b'private-fixture' not in response.data


def test_retrieve_requires_catalog_scope_and_exact_id(client):
    http, headers = client
    assert http.get('/v1/models/Local/org/model').status_code == 401
    inference = proxy_auth.create('inference', scopes=['inference'])['secret']
    assert http.get('/v1/models/Local/org/model', headers={
        'Authorization': f'Bearer {inference}',
    }).status_code == 403
    missing = http.get('/v1/models/org/model', headers=headers)
    assert missing.status_code == 404
    assert missing.json['error']['code'] == 'model_not_found'
