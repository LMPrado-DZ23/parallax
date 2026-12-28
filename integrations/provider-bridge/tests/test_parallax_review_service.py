import pytest

from ai_bridge.parallax_service import dispatch


def test_review_synthesis_preserves_divergence_without_authorizing_merge():
    result = dispatch('review_synthesize', [[
        {'reviewer': 'one', 'verdict': 'approve', 'findings': []},
        {'reviewer': 'two', 'verdict': 'reject', 'findings': []},
    ]])['result']
    assert result['decision'] == 'divergent'
    assert result['auto_merge'] is False
    assert result['requires_human_approval'] is True


def test_review_synthesis_rejects_invalid_and_duplicate_input():
    with pytest.raises(ValueError):
        dispatch('review_synthesize', [])
    with pytest.raises(ValueError):
        dispatch('review_synthesize', [[
            {'reviewer': 'same', 'verdict': 'approve'},
            {'reviewer': 'same', 'verdict': 'approve'},
        ]])


def test_review_analysis_deduplicates_without_claiming_workspace_verification():
    finding = {'severity': 'high', 'file': 'src/example.ts', 'line': 3, 'evidence': 'Observed issue'}
    result = dispatch('review_analyze', [[finding, finding]])['result']
    assert result['total'] == 1
    assert result['findings'][0]['line_status'] == 'unchecked'
    with pytest.raises(ValueError):
        dispatch('review_analyze', [])
    with pytest.raises(ValueError):
        dispatch('review_analyze', [[{**finding, 'file': '../outside'}]])
